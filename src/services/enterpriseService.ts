import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  provisionEmployeeAuthAccount,
  reauthenticateCurrentUser,
  uploadFileAsset,
} from '../lib/firebase';
import {
  allocateGlobalOrderNumbers,
  extractOrderSequenceNumber,
  formatOrderNumber,
  generateDocumentId,
  generateTrackingCode,
  recordAuditLog,
  syncOrderCounterAtLeast,
} from './firestoreService';
import { isStaffRole, isSuperAdminRole } from '../data/permissions';
import type {
  BankingSettingsDoc,
  CmsVersionRecord,
  CompanySettings,
  ContainerShipment,
  ContainerStage,
  CurrencyCode,
  DocumentLinkType,
  ExportDocType,
  ExportDocument,
  ExportOrder,
  FinanceRecord,
  FinanceRecordStatus,
  FinanceRecordType,
  HrAttendanceRecord,
  HrEmployee,
  HrLeaveRequest,
  HrPayrollRun,
  HrPrivateRecord,
  Inquiry,
  KycSubmission,
  LandingPageContent,
  OrderMilestone,
  PersistedUserRole,
  Quotation,
  RepOrderCurrency,
  RepOrderPayment,
  RepOrderStatus,
  RepPaymentMethod,
  SalesPreviousWork,
  ShippingMethod,
  SourcingRequest,
  TeamTask,
  TradeOrderMilestone,
  UserProfile,
  UserRole,
  Vehicle,
  VehicleInternalCost,
} from '../types/portal';

function toMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'object' && val !== null && 'toMillis' in val) {
    return (val as Timestamp).toMillis();
  }
  return 0;
}

// =============================================================================
// Sequential Code Generators (AUZ-JP-0001, AUZ-ORD-0001, AUZ-EMP-001)
// =============================================================================

export function generateNextStockCode(vehicles: Vehicle[]): string {
  let maxNum = 0;
  for (const v of vehicles) {
    const m = /^AUZ-JP-(\d+)$/i.exec(v.stockCode || '');
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `AUZ-JP-${String(maxNum + 1).padStart(4, '0')}`;
}

export function generateNextOrderNumber(orders: ExportOrder[]): string {
  let maxNum = 0;
  for (const o of orders) {
    const m = /^AUZ-ORD-(\d+)$/i.exec(o.orderNumber || '');
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `AUZ-ORD-${String(maxNum + 1).padStart(4, '0')}`;
}

export function generateNextEmployeeCode(employees: HrEmployee[]): string {
  const used = new Set<number>();
  for (const e of employees) {
    const m = /^(?:AUZ-)?EMP-(\d+)$/i.exec((e.employeeCode || '').trim());
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > 0) used.add(n);
    }
  }
  let next = 1;
  while (used.has(next)) {
    next++;
  }
  return `EMP-${String(next).padStart(3, '0')}`;
}

export function generateNextInvoiceNumber(
  prefix: string,
  records: FinanceRecord[]
): string {
  const cleanPrefix = (prefix || 'AUZ-INV').trim().toUpperCase();
  let maxNum = 0;
  const re = new RegExp(`^${cleanPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(\\d+)$`, 'i');
  for (const r of records) {
    const m = re.exec(r.referenceCode || '');
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `${cleanPrefix}-${String(maxNum + 1).padStart(4, '0')}`;
}

// =============================================================================
// Detailed Immutable Audit Logging (Who, What, Before, After, When)
// =============================================================================

export async function recordDetailedAuditLog(params: {
  actorRole: UserRole;
  actorName?: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const id = generateDocumentId('audit');
  try {
    await setDoc(doc(db, 'auditLogs', id), {
      actorUid: user.uid,
      actorName: (params.actorName || user.displayName || user.email || 'Staff').slice(0, 100),
      actorEmail: (user.email || 'unknown@auziotraders.com').slice(0, 120),
      actorRole: params.actorRole,
      action: params.action.slice(0, 80),
      targetType: params.targetType.slice(0, 60),
      targetId: params.targetId.slice(0, 120),
      summary: params.summary.slice(0, 500),
      before: params.before || null,
      after: params.after || null,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Detailed audit log warning:', err);
  }
}

// =============================================================================
// Private Vehicle Internal Costs (Manager / Owner / Finance Only)
// =============================================================================

export function subscribeVehicleInternalCosts(
  canView: boolean,
  onData: (costs: Record<string, VehicleInternalCost>) => void
): Unsubscribe {
  if (!canView) {
    onData({});
    return () => {};
  }
  return onSnapshot(
    collection(db, 'vehicleInternal'),
    (snap) => {
      const map: Record<string, VehicleInternalCost> = {};
      for (const d of snap.docs) {
        map[d.id] = { id: d.id, ...(d.data() as Omit<VehicleInternalCost, 'id'>) };
      }
      onData(map);
    },
    () => onData({})
  );
}

export async function saveVehicleInternalCost(
  vehicleId: string,
  input: Omit<VehicleInternalCost, 'id' | 'updatedAt'>,
  actorRole: UserRole,
  actorName?: string
): Promise<void> {
  const path = `vehicleInternal/${vehicleId}`;
  try {
    await setDoc(
      doc(db, 'vehicleInternal', vehicleId),
      {
        costPriceUsd: Math.max(0, Math.round(Number(input.costPriceUsd) || 0)),
        costCurrency: input.costCurrency || 'JPY',
        auctionFeeUsd: Math.max(0, Math.round(Number(input.auctionFeeUsd) || 0)),
        inlandTransportUsd: Math.max(0, Math.round(Number(input.inlandTransportUsd) || 0)),
        repairCostUsd: Math.max(0, Math.round(Number(input.repairCostUsd) || 0)),
        supplierName: (input.supplierName || '').trim().slice(0, 120),
        notes: (input.notes || '').trim().slice(0, 500),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    await recordDetailedAuditLog({
      actorRole,
      actorName,
      action: 'vehicle_cost_updated',
      targetType: 'vehicleInternal',
      targetId: vehicleId,
      summary: `Updated internal cost sheet for vehicle ${vehicleId}.`,
      after: {
        costPriceUsd: input.costPriceUsd,
        auctionFeeUsd: input.auctionFeeUsd,
        inlandTransportUsd: input.inlandTransportUsd,
      },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function requestVehicleReservation(params: {
  vehicle: Vehicle;
  repUid: string;
  repName: string;
  actorRole: UserRole;
}): Promise<void> {
  const path = `vehicles/${params.vehicle.id}`;
  try {
    await updateDoc(doc(db, 'vehicles', params.vehicle.id), {
      reservationRequestedByUid: params.repUid,
      reservationRequestedByName: params.repName,
      reservationStatus: 'pending',
      updatedAt: serverTimestamp(),
    });
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.repName,
      action: 'reservation_requested',
      targetType: 'vehicle',
      targetId: params.vehicle.id,
      summary: `${params.repName} requested reservation approval for ${params.vehicle.stockCode}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function decideVehicleReservation(params: {
  vehicle: Vehicle;
  approve: boolean;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  const path = `vehicles/${params.vehicle.id}`;
  try {
    await updateDoc(doc(db, 'vehicles', params.vehicle.id), {
      reservationStatus: params.approve ? 'approved' : 'rejected',
      status: params.approve ? 'reserved' : 'available',
      updatedAt: serverTimestamp(),
    });
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: params.approve ? 'reservation_approved' : 'reservation_rejected',
      targetType: 'vehicle',
      targetId: params.vehicle.id,
      summary: `${params.actorName} ${params.approve ? 'approved' : 'rejected'} reservation on ${params.vehicle.stockCode}.`,
      before: { status: params.vehicle.status },
      after: { status: params.approve ? 'reserved' : 'available' },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// =============================================================================
// Connected Order Creation & Auction Win/Loss Pipeline
// =============================================================================

export interface ManualClientInput {
  fullName: string;
  companyName?: string;
  accountType: 'customer' | 'dealer';
  email: string;
  phone: string;
  country: string;
  defaultPortId: string;
  assignedRepUid?: string;
  assignedRepName: string;
  assignedRepEmail: string;
  verified: boolean;
  openingBalanceJpy?: number;
  jpyRate?: number;
}

export async function createManualClientProfile(params: {
  input: ManualClientInput;
  actorRole: UserRole;
  actorName: string;
}): Promise<UserProfile> {
  const res = await bulkCreateManualClients({
    clients: [params.input],
    actorRole: params.actorRole,
    actorName: params.actorName,
  });
  return res.clients[0];
}

export async function bulkCreateManualClients(params: {
  clients: ManualClientInput[];
  actorRole: UserRole;
  actorName: string;
}): Promise<{ createdCount: number; clients: UserProfile[] }> {
  if (params.clients.length === 0) return { createdCount: 0, clients: [] };

  const nowIso = new Date().toISOString();
  const createdProfiles: UserProfile[] = [];
  const CHUNK_SIZE = 100;

  for (let start = 0; start < params.clients.length; start += CHUNK_SIZE) {
    const chunk = params.clients.slice(start, start + CHUNK_SIZE);
    const batch = writeBatch(db);

    for (const c of chunk) {
      const uid = generateDocumentId('cli');
      const fullName = c.fullName.trim().slice(0, 120);
      const companyName = (c.companyName || '').trim().slice(0, 120) || fullName;
      const email = c.email.trim().toLowerCase().slice(0, 160);
      const phone = c.phone.trim().slice(0, 40);
      const country = (c.country || 'United Kingdom').trim().slice(0, 80);
      const defaultPortId = (c.defaultPortId || 'southampton-uk').trim().slice(0, 64);
      const openingBalanceJpy = Math.max(0, Math.round(Number(c.openingBalanceJpy) || 0));
      const jpyRate = c.jpyRate && c.jpyRate > 0 ? c.jpyRate : 152;
      const advanceCreditUsd = openingBalanceJpy > 0 ? Math.round(openingBalanceJpy / jpyRate) : 0;
      const assignedRepUid = c.assignedRepUid || auth.currentUser?.uid || '';
      const assignedRepName = (c.assignedRepName || params.actorName || 'Sales Desk').trim().slice(0, 100);
      const assignedRepEmail = (c.assignedRepEmail || auth.currentUser?.email || '').trim().slice(0, 160);
      const role: 'customer' | 'dealer' = c.accountType === 'dealer' ? 'dealer' : 'customer';

      const profileDoc: Omit<UserProfile, 'createdAt' | 'updatedAt'> = {
        uid,
        email,
        displayName: fullName,
        role,
        accountStatus: 'active',
        companyName,
        country,
        defaultPortId,
        phone,
        consigneeName: companyName,
        consigneeAddress: country,
        kycStatus: c.verified ? 'approved' : 'pending',
        assignedRepUid,
        assignedRepName,
        assignedRepEmail,
        openingBalanceJpy,
        advanceCreditUsd,
        verified: Boolean(c.verified),
        archived: false,
      };

      batch.set(doc(db, 'users', uid), {
        ...profileDoc,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (openingBalanceJpy > 0 && advanceCreditUsd > 0) {
        const finId = generateDocumentId('fin');
        batch.set(doc(db, 'financeRecords', finId), {
          type: 'payment',
          referenceCode: `ADV-${uid.slice(-6).toUpperCase()}`,
          orderId: '',
          orderNumber: 'ADVANCE-CREDIT',
          counterpartyName: companyName,
          category: 'Client Opening Advance Credit',
          amountUsd: advanceCreditUsd,
          nativeAmount: openingBalanceJpy,
          lockedExchangeRate: jpyRate,
          currency: 'JPY',
          status: 'reconciled',
          reconciled: true,
          verifiedByName: params.actorName,
          verifiedAt: nowIso,
          transactionDate: nowIso.slice(0, 10),
          notes: `Opening advance credit for ${companyName} (${fullName}) · ¥${openingBalanceJpy.toLocaleString()}`,
          archived: false,
          createdByUid: auth.currentUser?.uid || assignedRepUid,
          createdByName: params.actorName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      createdProfiles.push(profileDoc);
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'users');
    }
  }

  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: createdProfiles.length === 1 ? 'client_onboarded' : 'clients_bulk_onboarded',
    targetType: 'user',
    targetId: createdProfiles[0]?.uid || 'bulk_clients',
    summary:
      createdProfiles.length === 1
        ? `Manually onboarded ${createdProfiles[0].role} "${createdProfiles[0].companyName}" (${createdProfiles[0].verified ? 'Verified' : 'Pending'}).`
        : `Manually onboarded ${createdProfiles.length} client/dealer accounts via quick-add grid.`,
    after: { count: createdProfiles.length },
  });

  return { createdCount: createdProfiles.length, clients: createdProfiles };
}

export async function createConnectedExportOrder(params: {
  existingOrders: ExportOrder[];
  existingFinance: FinanceRecord[];
  invoicePrefix?: string;
  customerId: string;
  customerName: string;
  customerCompany: string;
  vehicleId?: string;
  vehicleStockCode: string;
  chassisCode?: string;
  vehicleTitle: string;
  listingType: 'auzio_stock' | 'auction_listing' | 'partner_stock';
  destinationCountry: string;
  destinationPortId: string;
  destinationPortName: string;
  shippingMethod: 'roro' | 'container_20ft' | 'container_40ft';
  fobUsd: number;
  freightUsd: number;
  inspectionUsd: number;
  insuranceUsd: number;
  paidUsd?: number;
  cnfPriceNative?: number;
  paidNativeAmount?: number;
  currency: CurrencyCode;
  lockedExchangeRate?: number;
  authorizedMaxBidUsd?: number;
  placedBidUsd?: number;
  assignedRepUid: string;
  assignedRepName: string;
  teamLeadUid?: string;
  actorRole: UserRole;
  actorName: string;
  initialMilestone?: TradeOrderMilestone;
  quotationId?: string;
  dealDate?: string;
  containerId?: string;
  containerNumber?: string;
  vesselName?: string;
  etaDate?: string;
}): Promise<{ orderId: string; orderNumber: string; trackingCode: string }> {
  const orderId = generateDocumentId('ord');
  const [orderNumber] = await allocateGlobalOrderNumbers(1, params.existingOrders);
  const trackingCode = generateTrackingCode();
  const safeRate = params.lockedExchangeRate && params.lockedExchangeRate > 0 ? params.lockedExchangeRate : 1;
  const orderCurr = normalizeRepCurrency(params.currency || 'JPY');
  const hasExplicitCnfNative =
    typeof params.cnfPriceNative === 'number' && Number.isFinite(params.cnfPriceNative) && params.cnfPriceNative >= 0;
  const hasExplicitPaidNative =
    typeof params.paidNativeAmount === 'number' && Number.isFinite(params.paidNativeAmount) && params.paidNativeAmount >= 0;

  const totalCifUsd = hasExplicitCnfNative && safeRate > 0
    ? Math.max(0, Math.round(params.cnfPriceNative! / safeRate))
    : Math.round(
        (params.fobUsd || 0) +
          (params.freightUsd || 0) +
          (params.inspectionUsd || 0) +
          (params.insuranceUsd || 0)
      );
  const paidUsd = hasExplicitPaidNative && safeRate > 0
    ? Math.max(0, Math.round(params.paidNativeAmount! / safeRate))
    : Math.max(0, Math.round(params.paidUsd || 0));
  const balanceUsd = Math.max(0, totalCifUsd - paidUsd);

  const exactCnfNative = hasExplicitCnfNative
    ? Math.max(0, orderCurr === 'JPY' ? Math.round(params.cnfPriceNative!) : roundExactMoney(params.cnfPriceNative!))
    : Math.max(0, orderCurr === 'JPY' ? Math.round(totalCifUsd * safeRate) : roundExactMoney(totalCifUsd * safeRate));
  const exactPaidNative = hasExplicitPaidNative
    ? Math.max(0, orderCurr === 'JPY' ? Math.round(params.paidNativeAmount!) : roundExactMoney(params.paidNativeAmount!))
    : Math.max(0, orderCurr === 'JPY' ? Math.round(paidUsd * safeRate) : roundExactMoney(paidUsd * safeRate));
  const exactBalanceNative = Math.max(
    0,
    orderCurr === 'JPY' ? Math.round(exactCnfNative - exactPaidNative) : roundExactMoney(exactCnfNative - exactPaidNative)
  );

  const milestone: TradeOrderMilestone = params.initialMilestone || 'vehicle_purchased';
  const nowIso = new Date().toISOString();
  const cleanDealDate = (params.dealDate || '').trim().slice(0, 24) || nowIso.slice(0, 10);
  const cleanContainerNo = (params.containerNumber || '').trim().toUpperCase().slice(0, 32);
  const cleanVessel = (params.vesselName || '').trim().slice(0, 100);
  const cleanEta = (params.etaDate || '').trim().slice(0, 24);

  const initialRepPayments: RepOrderPayment[] =
    exactPaidNative > 0
      ? [
          {
            id: generateDocumentId('pay'),
            date: cleanDealDate,
            amount: exactPaidNative,
            currency: orderCurr,
            method: 'Bank transfer',
            reference: `INITIAL-${orderNumber}`,
            recordedByUid: auth.currentUser?.uid || params.assignedRepUid,
            recordedByName: params.actorName,
            createdAt: nowIso,
          },
        ]
      : [];

  const batch = writeBatch(db);
  batch.set(doc(db, 'orders', orderId), {
    orderNumber,
    trackingCode,
    quotationId: params.quotationId || '',
    customerId: params.customerId,
    customerName: params.customerName.trim().slice(0, 100),
    customerCompany: params.customerCompany.trim().slice(0, 120),
    vehicleId: params.vehicleId || '',
    vehicleStockCode: params.vehicleStockCode.trim().slice(0, 32),
    chassisCode: (params.chassisCode || '').trim().toUpperCase().slice(0, 40),
    vehicleTitle: params.vehicleTitle.trim().slice(0, 140),
    listingType: params.listingType,
    destinationCountry: params.destinationCountry.trim().slice(0, 80),
    destinationPortId: params.destinationPortId.trim().slice(0, 64),
    destinationPortName: params.destinationPortName.trim().slice(0, 100),
    shippingMethod: params.shippingMethod,
    fobUsd: hasExplicitCnfNative ? totalCifUsd : Math.round(params.fobUsd || 0),
    freightUsd: hasExplicitCnfNative ? 0 : Math.round(params.freightUsd || 0),
    inspectionUsd: hasExplicitCnfNative ? 0 : Math.round(params.inspectionUsd || 0),
    insuranceUsd: hasExplicitCnfNative ? 0 : Math.round(params.insuranceUsd || 0),
    totalCifUsd,
    paidUsd,
    balanceUsd,
    currency: orderCurr,
    orderCurrency: orderCurr,
    cnfPriceNative: exactCnfNative,
    paidAmountNative: exactPaidNative,
    balanceAmountNative: exactBalanceNative,
    repPayments: initialRepPayments,
    lockedExchangeRate: safeRate,
    lockedCurrency: orderCurr,
    lockedRateDate: cleanDealDate,
    dealDate: cleanDealDate,
    authorizedMaxBidUsd: Math.round(params.authorizedMaxBidUsd || 0),
    placedBidUsd: Math.round(params.placedBidUsd || 0),
    milestone,
    milestoneHistory: [
      {
        milestone,
        actorName: params.actorName,
        actorUid: auth.currentUser?.uid || params.assignedRepUid,
        timestamp: nowIso,
        note: `Order created (Deal date: ${cleanDealDate})`,
      },
    ],
    assignedRepUid: params.assignedRepUid,
    assignedRepName: params.assignedRepName,
    teamLeadUid: params.teamLeadUid || '',
    containerId: params.containerId || '',
    containerNumber: cleanContainerNo,
    vesselName: cleanVessel,
    voyageNumber: '',
    blNumber: '',
    etdDate: '',
    etaDate: cleanEta,
    scheduleIsEstimate: true,
    archived: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'orderStatus', trackingCode), {
    trackingCode,
    inquiryId: orderId,
    vehicleStockCode: params.vehicleStockCode,
    vehicleTitle: params.vehicleTitle,
    destinationPortName: params.destinationPortName,
    shippingMethod: params.shippingMethod,
    quotedCifUsd: totalCifUsd,
    currency: orderCurr,
    milestone,
    vesselName: cleanVessel,
    etaDate: cleanEta,
    publicNote: `Order ${orderNumber} created and active.`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Auto-update physical vehicle status to reserved/sold if linked
  if (params.vehicleId && !params.vehicleId.startsWith('live-')) {
    batch.update(doc(db, 'vehicles', params.vehicleId), {
      status:
        milestone === 'completed' || milestone === 'shipped' || milestone === 'arrived_port'
          ? 'sold'
          : 'reserved',
      updatedAt: serverTimestamp(),
    });
  }

  // Auto-create Proforma Invoice in Accounts (Rule 1: One Connected System)
  const invId = generateDocumentId('fin');
  const invCode = generateNextInvoiceNumber(
    params.invoicePrefix || 'AUZ-INV',
    params.existingFinance
  );
  batch.set(doc(db, 'financeRecords', invId), {
    type: 'invoice',
    invoiceKind: 'proforma',
    referenceCode: invCode,
    orderId,
    orderNumber,
    containerId: params.containerId || '',
    counterpartyName: params.customerCompany || params.customerName,
    category: 'Vehicle Export Proforma',
    amountUsd: totalCifUsd,
    nativeAmount: exactCnfNative,
    lockedExchangeRate: safeRate,
    currency: orderCurr,
    status: exactBalanceNative === 0 && exactCnfNative > 0 ? 'paid' : 'pending',
    reconciled: exactBalanceNative === 0 && exactCnfNative > 0,
    transactionDate: cleanDealDate,
    dueDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    notes: `Auto-generated from ${orderNumber} (${params.vehicleTitle})`,
    archived: false,
    createdByUid: auth.currentUser?.uid || params.assignedRepUid,
    createdByName: params.actorName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // If Amount Already Paid was entered, sync a reconciled payment record into Accounts
  if (exactPaidNative > 0 || paidUsd > 0) {
    const payId = generateDocumentId('fin');
    batch.set(doc(db, 'financeRecords', payId), {
      type: 'payment',
      referenceCode: `PAY-${orderNumber}`.slice(0, 32),
      orderId,
      orderNumber,
      containerId: params.containerId || '',
      counterpartyName: params.customerCompany || params.customerName,
      category: 'Customer Vehicle Payment',
      amountUsd: paidUsd,
      nativeAmount: exactPaidNative,
      lockedExchangeRate: safeRate,
      currency: orderCurr,
      status: 'reconciled',
      reconciled: true,
      verifiedByName: params.actorName,
      verifiedAt: nowIso,
      transactionDate: cleanDealDate,
      notes: `Initial / historical payment recorded on ${orderNumber}`,
      archived: false,
      createdByUid: auth.currentUser?.uid || params.assignedRepUid,
      createdByName: params.actorName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `orders/${orderId}`);
  }

  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'order_created',
    targetType: 'order',
    targetId: orderId,
    summary: `Created connected order ${orderNumber} (${params.vehicleTitle}) and auto-issued Proforma ${invCode}.`,
    after: { orderNumber, totalCifUsd, paidUsd, milestone, invoiceCode: invCode },
  });

  return { orderId, orderNumber, trackingCode };
}

export async function advanceOrderMilestoneWithHistory(params: {
  order: ExportOrder;
  nextMilestone: TradeOrderMilestone;
  note?: string;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const prevHistory = Array.isArray(params.order.milestoneHistory)
    ? params.order.milestoneHistory
    : [];
  const nextHistory = [
    ...prevHistory,
    {
      milestone: params.nextMilestone,
      actorName: params.actorName,
      actorUid: auth.currentUser?.uid || '',
      timestamp: nowIso,
      note: params.note || '',
    },
  ];

  const batch = writeBatch(db);
  batch.update(doc(db, 'orders', params.order.id), {
    milestone: params.nextMilestone,
    milestoneHistory: nextHistory,
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'orderStatus', params.order.trackingCode),
    {
      trackingCode: params.order.trackingCode,
      inquiryId: params.order.id,
      vehicleStockCode: params.order.vehicleStockCode,
      vehicleTitle: params.order.vehicleTitle,
      destinationPortName: params.order.destinationPortName,
      shippingMethod: params.order.shippingMethod,
      quotedCifUsd: params.order.totalCifUsd,
      currency: params.order.currency,
      milestone: params.nextMilestone,
      vesselName: params.order.vesselName || '',
      etaDate: params.order.etaDate || '',
      publicNote: `Stage updated to ${params.nextMilestone.replace(/_/g, ' ')}.`,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  // Sync physical vehicle status when sold / shipped
  if (params.order.vehicleId && !params.order.vehicleId.startsWith('live-')) {
    if (
      params.nextMilestone === 'payment_received' ||
      params.nextMilestone === 'shipped' ||
      params.nextMilestone === 'completed'
    ) {
      batch.update(doc(db, 'vehicles', params.order.vehicleId), {
        status: 'sold',
        updatedAt: serverTimestamp(),
      });
    }
  }

  await batch.commit();
  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'order_milestone_updated',
    targetType: 'order',
    targetId: params.order.id,
    summary: `Moved ${params.order.orderNumber} from ${params.order.milestone} to ${params.nextMilestone}.`,
    before: { milestone: params.order.milestone },
    after: { milestone: params.nextMilestone },
  });
}

export async function assignOrderLogistics(params: {
  order: ExportOrder;
  container?: ContainerShipment | null;
  containerNumber: string;
  vesselName: string;
  voyageNumber: string;
  blNumber: string;
  etdDate: string;
  etaDate: string;
  shippingMethod: 'roro' | 'container_20ft' | 'container_40ft';
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  const cleanContainerNo = params.containerNumber.trim().toUpperCase().slice(0, 32);
  const cleanVessel = params.vesselName.trim().slice(0, 100);
  const cleanVoyage = params.voyageNumber.trim().slice(0, 40);
  const cleanBl = params.blNumber.trim().toUpperCase().slice(0, 60);
  const cleanEtd = params.etdDate.trim().slice(0, 24);
  const cleanEta = params.etaDate.trim().slice(0, 24);

  const batch = writeBatch(db);
  batch.update(doc(db, 'orders', params.order.id), {
    containerId: params.container?.id || params.order.containerId || '',
    containerNumber: cleanContainerNo,
    vesselName: cleanVessel,
    voyageNumber: cleanVoyage,
    blNumber: cleanBl,
    etdDate: cleanEtd,
    etaDate: cleanEta,
    shippingMethod: params.shippingMethod,
    updatedAt: serverTimestamp(),
  });

  if (params.container) {
    const nextOrderIds = Array.from(new Set([...(params.container.orderIds || []), params.order.id]));
    const nextVehicleIds = params.order.vehicleId
      ? Array.from(new Set([...(params.container.vehicleIds || []), params.order.vehicleId]))
      : params.container.vehicleIds || [];
    batch.update(doc(db, 'containers', params.container.id), {
      orderIds: nextOrderIds,
      vehicleIds: nextVehicleIds,
      updatedAt: serverTimestamp(),
    });
  }

  if (params.order.trackingCode) {
    batch.set(
      doc(db, 'orderStatus', params.order.trackingCode),
      {
        trackingCode: params.order.trackingCode,
        inquiryId: params.order.id,
        vehicleStockCode: params.order.vehicleStockCode,
        vehicleTitle: params.order.vehicleTitle,
        destinationPortName: params.order.destinationPortName,
        shippingMethod: params.shippingMethod,
        quotedCifUsd: params.order.totalCifUsd,
        currency: params.order.currency,
        milestone: params.order.milestone,
        vesselName: cleanVessel,
        etaDate: cleanEta,
        publicNote: `Logistics updated${cleanContainerNo ? ` · Container ${cleanContainerNo}` : ''}${cleanVessel ? ` · Vessel ${cleanVessel}` : ''}.`,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${params.order.id}`);
  }

  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'order_logistics_assigned',
    targetType: 'order',
    targetId: params.order.id,
    summary: `Assigned shipping logistics on ${params.order.orderNumber}: ${cleanContainerNo || 'Ro-Ro'} / ${cleanVessel || 'Vessel TBD'}.`,
    after: { containerNumber: cleanContainerNo, vesselName: cleanVessel, blNumber: cleanBl, shippingMethod: params.shippingMethod },
  });
}

export async function logOrderPaymentAndSyncAccounts(params: {
  order: ExportOrder;
  existingFinance: FinanceRecord[];
  amountNative: number;
  currency: CurrencyCode;
  fxRateToUsd: number; // units of currency per 1 USD (e.g. 152 for JPY, 1 for USD)
  referenceCode: string;
  transactionDate: string;
  notes?: string;
  actorRole: UserRole;
  actorName: string;
}): Promise<{ paymentId: string; amountUsd: number; nextPaidUsd: number; nextBalanceUsd: number }> {
  const safeRate = params.fxRateToUsd > 0 ? params.fxRateToUsd : 1;
  const amountUsd = Math.max(1, Math.round(params.amountNative / safeRate));
  const paymentId = generateDocumentId('fin');
  const nowIso = new Date().toISOString();

  const existingVerifiedPaid = params.existingFinance
    .filter(
      (f) =>
        f.orderId === params.order.id &&
        f.type === 'payment' &&
        f.reconciled &&
        f.status !== 'reversed'
    )
    .reduce((sum, f) => sum + (Number(f.amountUsd) || 0), 0);

  const baselinePaid = Math.max(existingVerifiedPaid, Number(params.order.paidUsd) || 0);
  const nextPaidUsd = baselinePaid + amountUsd;
  const nextBalanceUsd = Math.max(0, Math.round((params.order.totalCifUsd || 0) - nextPaidUsd));
  const refCode =
    params.referenceCode.trim().slice(0, 48) ||
    generateNextInvoiceNumber('AUZ-PAY', params.existingFinance);

  const exactAmountNative =
    normalizeRepCurrency(params.currency || 'JPY') === 'JPY'
      ? Math.max(0, Math.round(Number(params.amountNative) || 0))
      : Math.max(0, roundExactMoney(Number(params.amountNative) || 0));

  const currentPricing = getOrderNativePricing(params.order);
  const paymentCurr = normalizeRepCurrency(params.currency || currentPricing.currency || 'JPY');
  const nextPaidNative =
    paymentCurr === currentPricing.currency
      ? paymentCurr === 'JPY'
        ? Math.round(currentPricing.paid + exactAmountNative)
        : roundExactMoney(currentPricing.paid + exactAmountNative)
      : currentPricing.currency === 'JPY'
        ? Math.round(currentPricing.paid + amountUsd * (params.order.lockedExchangeRate || safeRate))
        : roundExactMoney(currentPricing.paid + amountUsd);
  const nextBalanceNative = Math.max(
    0,
    currentPricing.currency === 'JPY'
      ? Math.round(currentPricing.cnf - nextPaidNative)
      : roundExactMoney(currentPricing.cnf - nextPaidNative)
  );
  const existingRepPayments = Array.isArray(params.order.repPayments) ? params.order.repPayments : [];
  const nextRepPayments: RepOrderPayment[] = [
    ...existingRepPayments,
    {
      id: paymentId,
      date: params.transactionDate || nowIso.slice(0, 10),
      amount: exactAmountNative,
      currency: paymentCurr,
      method: 'Bank transfer' as const,
      reference: refCode,
      recordedByUid: auth.currentUser?.uid || '',
      recordedByName: params.actorName,
      createdAt: nowIso,
    },
  ].slice(-50);

  const batch = writeBatch(db);
  batch.set(doc(db, 'financeRecords', paymentId), {
    type: 'payment',
    referenceCode: refCode,
    orderId: params.order.id,
    orderNumber: params.order.orderNumber,
    containerId: params.order.containerId || '',
    counterpartyName: params.order.customerCompany || params.order.customerName,
    category: 'Customer Vehicle Payment',
    amountUsd,
    nativeAmount: exactAmountNative,
    lockedExchangeRate: safeRate,
    currency: params.currency,
    status: 'reconciled',
    reconciled: true,
    verifiedByName: params.actorName,
    verifiedAt: nowIso,
    transactionDate: params.transactionDate || nowIso.slice(0, 10),
    notes: (params.notes || `Payment logged from Order ${params.order.orderNumber}`).trim().slice(0, 400),
    archived: false,
    createdByUid: auth.currentUser?.uid || '',
    createdByName: params.actorName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(db, 'orders', params.order.id), {
    paidUsd: nextPaidUsd,
    balanceUsd: nextBalanceUsd,
    orderCurrency: currentPricing.currency,
    cnfPriceNative: currentPricing.cnf,
    paidAmountNative: nextPaidNative,
    balanceAmountNative: nextBalanceNative,
    repPayments: nextRepPayments,
    financialEditedAt: nowIso,
    ...(nextBalanceNative === 0 && params.order.milestone === 'payment_pending'
      ? { milestone: 'payment_received' }
      : {}),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `financeRecords/${paymentId}`);
  }

  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'order_payment_logged',
    targetType: 'financeRecord',
    targetId: paymentId,
    summary: `Logged payment ${refCode} ($${amountUsd.toLocaleString()} / ${params.currency} ${Math.round(params.amountNative).toLocaleString()}) on ${params.order.orderNumber} and synced to Accounts.`,
    after: { orderNumber: params.order.orderNumber, amountUsd, nextPaidUsd, nextBalanceUsd },
  });

  return { paymentId, amountUsd, nextPaidUsd, nextBalanceUsd };
}

export interface HistoricalOrderCsvInput {
  orderNumber?: string;
  customerName: string;
  customerCompany?: string;
  customerId?: string;
  vehicleTitle: string;
  stockCode?: string;
  chassisCode?: string;
  destinationPortName: string;
  destinationCountry?: string;
  destinationPortId?: string;
  totalUsd: number;
  paidUsd: number;
  cnfPriceNative?: number;
  paidAmountNative?: number;
  containerNumber?: string;
  vesselName?: string;
  dealDate?: string;
  etaDate?: string;
  shippingMethod: 'roro' | 'container_20ft' | 'container_40ft';
  milestone: TradeOrderMilestone;
  currency: CurrencyCode;
  lockedExchangeRate: number;
  assignedRepUid: string;
  assignedRepName: string;
}

export async function bulkImportHistoricalOrders(params: {
  rows: HistoricalOrderCsvInput[];
  existingOrders: ExportOrder[];
  actorRole: UserRole;
  actorName: string;
  sourceLabel?: string;
}): Promise<{ importedCount: number }> {
  if (params.rows.length === 0) return { importedCount: 0 };

  const nowIso = new Date().toISOString();
  const runningOrders = [...params.existingOrders];
  const sourceLabel = params.sourceLabel || 'Historical Orders CSV';
  let importedCount = 0;

  const autoNumberNeeded = params.rows.filter((r) => !(r.orderNumber || '').trim()).length;
  const allocatedNumbers =
    autoNumberNeeded > 0
      ? await allocateGlobalOrderNumbers(autoNumberNeeded, params.existingOrders)
      : [];
  let allocIdx = 0;
  let maxExplicitSeq = 0;

  // Commit in batches of 80 rows (each row uses up to 4 writes = 320 ops < 500 Firestore limit)
  const CHUNK_SIZE = 80;
  for (let start = 0; start < params.rows.length; start += CHUNK_SIZE) {
    const chunk = params.rows.slice(start, start + CHUNK_SIZE);
    const batch = writeBatch(db);

    for (const row of chunk) {
      const orderId = generateDocumentId('ord');
      const explicitNumber = (row.orderNumber || '').trim().toUpperCase();
      if (explicitNumber) {
        const seq = extractOrderSequenceNumber(explicitNumber);
        if (seq > maxExplicitSeq) maxExplicitSeq = seq;
      }
      const orderNumber = explicitNumber || allocatedNumbers[allocIdx++];
      const trackingCode = generateTrackingCode();
      const rowCurr = normalizeRepCurrency(row.currency || 'JPY');
      const safeRate = row.lockedExchangeRate && row.lockedExchangeRate > 0 ? row.lockedExchangeRate : 1;
      const hasExplicitCnfNative =
        typeof row.cnfPriceNative === 'number' && Number.isFinite(row.cnfPriceNative) && row.cnfPriceNative >= 0;
      const hasExplicitPaidNative =
        typeof row.paidAmountNative === 'number' && Number.isFinite(row.paidAmountNative) && row.paidAmountNative >= 0;
      const totalCifUsd = hasExplicitCnfNative && safeRate > 0
        ? Math.max(0, Math.round(row.cnfPriceNative! / safeRate))
        : Math.max(0, Math.round(row.totalUsd || 0));
      const paidUsd = hasExplicitPaidNative && safeRate > 0
        ? Math.max(0, Math.round(row.paidAmountNative! / safeRate))
        : Math.max(0, Math.min(totalCifUsd || Number.MAX_SAFE_INTEGER, Math.round(row.paidUsd || 0)));
      const balanceUsd = Math.max(0, totalCifUsd - paidUsd);

      const exactCnfNative = hasExplicitCnfNative
        ? Math.max(0, rowCurr === 'JPY' ? Math.round(row.cnfPriceNative!) : roundExactMoney(row.cnfPriceNative!))
        : Math.max(0, rowCurr === 'JPY' ? Math.round(totalCifUsd * safeRate) : roundExactMoney(totalCifUsd * safeRate));
      const exactPaidNative = hasExplicitPaidNative
        ? Math.max(0, rowCurr === 'JPY' ? Math.round(row.paidAmountNative!) : roundExactMoney(row.paidAmountNative!))
        : Math.max(0, rowCurr === 'JPY' ? Math.round(paidUsd * safeRate) : roundExactMoney(paidUsd * safeRate));
      const exactBalanceNative = Math.max(
        0,
        rowCurr === 'JPY' ? Math.round(exactCnfNative - exactPaidNative) : roundExactMoney(exactCnfNative - exactPaidNative)
      );

      const cleanContainer = (row.containerNumber || '').trim().toUpperCase().slice(0, 32);
      const cleanChassis = (row.chassisCode || '').trim().toUpperCase().slice(0, 40);
      const cleanStockCode = (row.stockCode || '').trim().toUpperCase().slice(0, 32) || cleanChassis || 'MAN';
      const cleanDealDate = (row.dealDate || '').trim().slice(0, 24) || nowIso.slice(0, 10);
      const cleanEta = (row.etaDate || '').trim().slice(0, 24);
      const cleanVessel = (row.vesselName || '').trim().slice(0, 100);

      batch.set(doc(db, 'orders', orderId), {
        orderNumber,
        trackingCode,
        quotationId: '',
        customerId: row.customerId || '',
        customerName: row.customerName.trim().slice(0, 100),
        customerCompany: (row.customerCompany || row.customerName).trim().slice(0, 120),
        vehicleId: '',
        vehicleStockCode: cleanStockCode,
        chassisCode: cleanChassis,
        vehicleTitle: row.vehicleTitle.trim().slice(0, 140),
        listingType: 'auzio_stock',
        destinationCountry: (row.destinationCountry || 'United Kingdom').trim().slice(0, 80),
        destinationPortId: (row.destinationPortId || 'southampton-uk').trim().slice(0, 64),
        destinationPortName: row.destinationPortName.trim().slice(0, 100),
        shippingMethod: row.shippingMethod,
        fobUsd: totalCifUsd,
        freightUsd: 0,
        inspectionUsd: 0,
        insuranceUsd: 0,
        totalCifUsd,
        paidUsd,
        balanceUsd,
        currency: rowCurr,
        orderCurrency: rowCurr,
        cnfPriceNative: exactCnfNative,
        paidAmountNative: exactPaidNative,
        balanceAmountNative: exactBalanceNative,
        lockedExchangeRate: safeRate,
        lockedCurrency: rowCurr,
        lockedRateDate: cleanDealDate,
        dealDate: cleanDealDate,
        authorizedMaxBidUsd: 0,
        placedBidUsd: 0,
        milestone: row.milestone,
        milestoneHistory: [
          {
            milestone: row.milestone,
            actorName: params.actorName,
            actorUid: auth.currentUser?.uid || row.assignedRepUid,
            timestamp: nowIso,
            note: `Entered via ${sourceLabel} (Deal date: ${cleanDealDate})`,
          },
        ],
        assignedRepUid: row.assignedRepUid,
        assignedRepName: row.assignedRepName,
        teamLeadUid: '',
        containerNumber: cleanContainer,
        vesselName: cleanVessel,
        voyageNumber: '',
        blNumber: '',
        etdDate: '',
        etaDate: cleanEta,
        scheduleIsEstimate: true,
        archived: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'orderStatus', trackingCode), {
        trackingCode,
        inquiryId: orderId,
        vehicleStockCode: cleanStockCode,
        vehicleTitle: row.vehicleTitle.trim().slice(0, 140),
        destinationPortName: row.destinationPortName.trim().slice(0, 100),
        shippingMethod: row.shippingMethod,
        quotedCifUsd: totalCifUsd,
        currency: row.currency || 'JPY',
        milestone: row.milestone,
        vesselName: cleanVessel,
        etaDate: cleanEta,
        publicNote: `Export order ${orderNumber} recorded.`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (totalCifUsd > 0) {
        const invId = generateDocumentId('fin');
        batch.set(doc(db, 'financeRecords', invId), {
          type: 'invoice',
          invoiceKind: 'proforma',
          referenceCode: `INV-${orderNumber}`.slice(0, 32),
          orderId,
          orderNumber,
          counterpartyName: (row.customerCompany || row.customerName).trim().slice(0, 120),
          category: 'Vehicle Export Proforma',
          amountUsd: totalCifUsd,
          nativeAmount: Math.round(totalCifUsd * safeRate),
          lockedExchangeRate: safeRate,
          currency: row.currency || 'JPY',
          status: balanceUsd === 0 ? 'paid' : 'pending',
          reconciled: balanceUsd === 0,
          transactionDate: cleanDealDate,
          dueDate: cleanDealDate,
          notes: `Synced from ${sourceLabel} (${orderNumber})`,
          archived: false,
          createdByUid: auth.currentUser?.uid || row.assignedRepUid,
          createdByName: params.actorName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (paidUsd > 0) {
        const payId = generateDocumentId('fin');
        batch.set(doc(db, 'financeRecords', payId), {
          type: 'payment',
          referenceCode: `PAY-${orderNumber}`.slice(0, 32),
          orderId,
          orderNumber,
          counterpartyName: (row.customerCompany || row.customerName).trim().slice(0, 120),
          category: 'Customer Vehicle Payment',
          amountUsd: paidUsd,
          nativeAmount: Math.round(paidUsd * safeRate),
          lockedExchangeRate: safeRate,
          currency: row.currency || 'JPY',
          status: 'reconciled',
          reconciled: true,
          verifiedByName: params.actorName,
          verifiedAt: nowIso,
          transactionDate: cleanDealDate,
          notes: `Recorded paid amount for ${orderNumber} (${sourceLabel})`,
          archived: false,
          createdByUid: auth.currentUser?.uid || row.assignedRepUid,
          createdByName: params.actorName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      runningOrders.push({
        id: orderId,
        orderNumber,
        trackingCode,
        quotationId: '',
        customerId: row.customerId || '',
        customerName: row.customerName,
        customerCompany: row.customerCompany || row.customerName,
        vehicleId: '',
        vehicleStockCode: cleanStockCode,
        chassisCode: cleanChassis,
        vehicleTitle: row.vehicleTitle,
        listingType: 'auzio_stock',
        destinationCountry: row.destinationCountry || 'United Kingdom',
        destinationPortId: row.destinationPortId || 'southampton-uk',
        destinationPortName: row.destinationPortName,
        shippingMethod: row.shippingMethod,
        fobUsd: totalCifUsd,
        freightUsd: 0,
        inspectionUsd: 0,
        insuranceUsd: 0,
        totalCifUsd,
        paidUsd,
        balanceUsd,
        currency: row.currency || 'JPY',
        dealDate: cleanDealDate,
        authorizedMaxBidUsd: 0,
        placedBidUsd: 0,
        milestone: row.milestone,
        vesselName: cleanVessel,
        voyageNumber: '',
        blNumber: '',
        etdDate: '',
        etaDate: cleanEta,
        scheduleIsEstimate: true,
      });
      importedCount++;
    }

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'orders');
    }
  }

  if (maxExplicitSeq > 0) {
    await syncOrderCounterAtLeast(maxExplicitSeq);
  }

  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'orders_bulk_created',
    targetType: 'order',
    targetId: 'bulk_import',
    summary: `Recorded ${importedCount} export order(s) via ${sourceLabel}.`,
    after: { importedCount, sourceLabel },
  });

  return { importedCount };
}

export async function permanentlyDeleteOrder(params: {
  order: ExportOrder;
  containers?: ContainerShipment[];
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'orders', params.order.id));
  if (params.order.trackingCode) {
    batch.delete(doc(db, 'orderStatus', params.order.trackingCode));
  }

  // Unlink order from any assigned container cleanly
  if (params.containers && params.containers.length > 0) {
    for (const cnt of params.containers) {
      if (cnt.orderIds?.includes(params.order.id)) {
        batch.update(doc(db, 'containers', cnt.id), {
          orderIds: cnt.orderIds.filter((oid) => oid !== params.order.id),
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `orders/${params.order.id}`);
  }

  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'order_permanently_deleted',
    targetType: 'order',
    targetId: params.order.id,
    summary: `Permanently deleted order ${params.order.orderNumber} (${params.order.vehicleTitle}) for ${params.order.customerName}.`,
    before: {
      orderNumber: params.order.orderNumber,
      totalCifUsd: params.order.totalCifUsd,
      milestone: params.order.milestone,
    },
    after: { deleted: true },
  });
}

// =============================================================================
// Container-Based Logistics (containers collection)
// =============================================================================

export function subscribeContainers(
  canView: boolean,
  onData: (items: ContainerShipment[]) => void
): Unsubscribe {
  if (!canView) {
    onData([]);
    return () => {};
  }
  return onSnapshot(
    collection(db, 'containers'),
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<ContainerShipment, 'id'>) }))
        .filter((c) => !c.archived)
        .sort((a, b) => toMs(b.updatedAt) - toMs(a.updatedAt));
      onData(list);
    },
    () => onData([])
  );
}

const CONTAINER_STAGE_TO_ORDER_MILESTONE: Record<ContainerStage, TradeOrderMilestone> = {
  in_yard: 'vehicle_in_yard',
  vessel_booked: 'shipment_booked',
  on_water: 'shipped',
  arrived_port: 'arrived_port',
  delivered: 'completed',
};

export async function saveContainerShipment(params: {
  input: Omit<ContainerShipment, 'id' | 'createdAt' | 'updatedAt'>;
  existing?: ContainerShipment | null;
  linkedOrders: ExportOrder[];
  actorRole: UserRole;
  actorName: string;
  autoSplitShippingExpense?: boolean;
}): Promise<string> {
  const id = params.existing?.id || generateDocumentId('cnt');
  const nowIso = new Date().toISOString();
  const shipmentType = params.input.shipmentType || 'container_40ft';
  const payload = {
    containerNumber: params.input.containerNumber.trim().toUpperCase().slice(0, 32),
    shipmentType,
    sealNumber: params.input.sealNumber.trim().toUpperCase().slice(0, 32),
    shippingLine: params.input.shippingLine.trim().slice(0, 80),
    vesselName: params.input.vesselName.trim().slice(0, 100),
    imoNumber: params.input.imoNumber.trim().slice(0, 20),
    mmsiNumber: params.input.mmsiNumber.replace(/\D/g, '').slice(0, 9),
    voyageNumber: params.input.voyageNumber.trim().slice(0, 40),
    loadingPort: params.input.loadingPort.trim().slice(0, 60) || 'Yokohama',
    dischargePort: params.input.dischargePort.trim().slice(0, 60) || 'Southampton',
    blNumber: params.input.blNumber.trim().toUpperCase().slice(0, 48),
    etdDate: params.input.etdDate.trim().slice(0, 24),
    etaDate: params.input.etaDate.trim().slice(0, 24),
    originalEtaDate:
      params.existing?.originalEtaDate || params.input.etaDate.trim().slice(0, 24),
    shippingCostUsd: Math.max(0, Math.round(Number(params.input.shippingCostUsd) || 0)),
    clearingAgentName: params.input.clearingAgentName.trim().slice(0, 100),
    clearingAgentPhone: params.input.clearingAgentPhone.trim().slice(0, 40),
    customsStatus: params.input.customsStatus || 'pending',
    stage: params.input.stage || 'in_yard',
    orderIds: Array.from(new Set(params.input.orderIds || [])),
    vehicleIds: Array.from(new Set(params.input.vehicleIds || [])),
    courierName: (params.input.courierName || '').trim().slice(0, 60),
    courierTrackingNumber: (params.input.courierTrackingNumber || '').trim().slice(0, 60),
    notes: (params.input.notes || '').trim().slice(0, 600),
    archived: false,
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  if (params.existing) {
    batch.set(doc(db, 'containers', id), payload, { merge: true });
  } else {
    batch.set(doc(db, 'containers', id), { ...payload, createdAt: serverTimestamp() });
  }

  // Cascade container stage, shipment type, vessel, B/L, ETD, ETA to every linked order!
  const targetMilestone = CONTAINER_STAGE_TO_ORDER_MILESTONE[payload.stage];
  for (const order of params.linkedOrders) {
    if (!payload.orderIds.includes(order.id)) continue;
    const prevHistory = Array.isArray(order.milestoneHistory) ? order.milestoneHistory : [];
    const nextHistory =
      order.milestone !== targetMilestone
        ? [
            ...prevHistory,
            {
              milestone: targetMilestone,
              actorName: params.actorName,
              actorUid: auth.currentUser?.uid || '',
              timestamp: nowIso,
              note: `Auto-synced from container ${payload.containerNumber} (${payload.stage.replace(/_/g, ' ')})`,
            },
          ]
        : prevHistory;

    batch.update(doc(db, 'orders', order.id), {
      containerId: id,
      containerNumber: payload.containerNumber,
      shippingMethod: shipmentType,
      vesselName: payload.vesselName,
      vesselMmsi: payload.mmsiNumber,
      voyageNumber: payload.voyageNumber,
      blNumber: payload.blNumber,
      etdDate: payload.etdDate,
      etaDate: payload.etaDate,
      milestone: targetMilestone,
      milestoneHistory: nextHistory,
      courierName: payload.courierName,
      courierTrackingNumber: payload.courierTrackingNumber,
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, 'orderStatus', order.trackingCode),
      {
        trackingCode: order.trackingCode,
        inquiryId: order.id,
        vehicleStockCode: order.vehicleStockCode,
        vehicleTitle: order.vehicleTitle,
        destinationPortName: payload.dischargePort || order.destinationPortName,
        shippingMethod: shipmentType,
        quotedCifUsd: order.totalCifUsd,
        currency: order.currency,
        milestone: targetMilestone,
        vesselName: payload.vesselName,
        vesselMmsi: payload.mmsiNumber,
        etaDate: payload.etaDate,
        publicNote: `Container ${payload.containerNumber} (${payload.stage.replace(/_/g, ' ')}) · Discharge: ${payload.dischargePort}.`,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  // Unlink any orders removed from this container during edit
  if (params.existing?.orderIds?.length) {
    for (const prevId of params.existing.orderIds) {
      if (!payload.orderIds.includes(prevId)) {
        const removedOrder = params.linkedOrders.find((o) => o.id === prevId);
        if (removedOrder) {
          batch.update(doc(db, 'orders', prevId), {
            containerId: '',
            containerNumber: '',
            updatedAt: serverTimestamp(),
          });
        }
      }
    }
  }

  // Auto-split container shipping cost across linked orders into Accounts
  if (
    params.autoSplitShippingExpense &&
    payload.shippingCostUsd > 0 &&
    payload.orderIds.length > 0
  ) {
    const perCarUsd = Math.round(payload.shippingCostUsd / payload.orderIds.length);
    for (const orderId of payload.orderIds) {
      const ord = params.linkedOrders.find((o) => o.id === orderId);
      const expId = generateDocumentId('fin');
      batch.set(doc(db, 'financeRecords', expId), {
        type: 'expense',
        referenceCode: `SHP-${payload.containerNumber}-${ord?.orderNumber || orderId.slice(-4)}`,
        orderId,
        orderNumber: ord?.orderNumber || orderId,
        containerId: id,
        counterpartyName: payload.shippingLine || 'Ocean Carrier',
        category: 'Container Freight Split',
        amountUsd: perCarUsd,
        currency: 'USD',
        status: 'pending',
        reconciled: false,
        transactionDate: nowIso.slice(0, 10),
        notes: `Auto-split 1/${payload.orderIds.length} of $${payload.shippingCostUsd.toLocaleString()} container ${payload.containerNumber} freight`,
        archived: false,
        createdByUid: auth.currentUser?.uid || '',
        createdByName: params.actorName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `containers/${id}`);
  }

  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: params.existing ? 'container_updated' : 'container_created',
    targetType: 'container',
    targetId: id,
    summary: `${params.existing ? 'Updated' : 'Created'} shipment ${payload.containerNumber} (${shipmentType}, ${payload.stage}, ${payload.orderIds.length} linked cars, discharge ${payload.dischargePort}).`,
    before: params.existing ? { stage: params.existing.stage, etaDate: params.existing.etaDate } : null,
    after: { stage: payload.stage, shipmentType, etaDate: payload.etaDate, orderCount: payload.orderIds.length },
  });

  return id;
}

export async function archiveContainerShipment(
  container: ContainerShipment,
  actorRole: UserRole,
  actorName: string
): Promise<void> {
  await updateDoc(doc(db, 'containers', container.id), {
    archived: true,
    updatedAt: serverTimestamp(),
  });
  await recordDetailedAuditLog({
    actorRole,
    actorName,
    action: 'container_archived',
    targetType: 'container',
    targetId: container.id,
    summary: `Archived container ${container.containerNumber}.`,
  });
}

// =============================================================================
// Documents Vault Enhancements (Balance Lock, Versioning, View Logs)
// =============================================================================

export const PERMANENTLY_INTERNAL_DOC_TYPES: ExportDocType[] = [
  'internal_cost_sheet',
  'auction_purchase_invoice',
];

export const BALANCE_LOCKED_DOC_TYPES: ExportDocType[] = [
  'bill_of_lading',
  'export_certificate',
];

export async function createVaultDocument(input: {
  linkType?: 'order' | 'container' | 'client' | 'company';
  orderId?: string;
  orderNumber?: string;
  customerId?: string;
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
  uploadedByName: string;
  notes: string;
  actorRole: UserRole;
}): Promise<string> {
  const id = generateDocumentId('doc');
  const resolvedLinkType =
    input.linkType ||
    (input.orderId
      ? 'order'
      : input.containerId
      ? 'container'
      : input.customerId
      ? 'client'
      : 'company');
  const cleanOrderNumber = (input.orderNumber || '').trim().slice(0, 32);
  const cleanContainerNumber = (input.containerNumber || '').trim().toUpperCase().slice(0, 32);
  const cleanClientName = (input.clientName || '').trim().slice(0, 120);

  // Rule: Every uploaded document defaults to Internal only (isCustomerVisible: false)
  await setDoc(doc(db, 'documents', id), {
    linkType: resolvedLinkType,
    orderId: (input.orderId || '').trim().slice(0, 128),
    orderNumber: cleanOrderNumber,
    customerId: (input.customerId || '').trim().slice(0, 128),
    clientName: cleanClientName,
    chassisCode: (input.chassisCode || '').trim().toUpperCase().slice(0, 60),
    containerId: (input.containerId || '').trim().slice(0, 64),
    containerNumber: cleanContainerNumber,
    title: input.title.trim().slice(0, 140),
    docType: input.docType,
    fileName: input.fileName.trim().slice(0, 160),
    fileUrl: input.fileUrl,
    fileSizeBytes: Math.max(0, Math.round(Number(input.fileSizeBytes) || 0)),
    mimeType: (input.mimeType || '').trim().slice(0, 120),
    isCustomerVisible: false,
    uploadedByUid: auth.currentUser?.uid || '',
    uploadedByName: input.uploadedByName.trim().slice(0, 100),
    notes: input.notes.trim().slice(0, 500),
    version: 1,
    previousVersions: [],
    viewLogs: [],
    archived: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  const targetLabel =
    cleanOrderNumber || cleanContainerNumber || cleanClientName || 'General / Company';
  await recordDetailedAuditLog({
    actorRole: input.actorRole,
    actorName: input.uploadedByName,
    action: 'document_uploaded',
    targetType: 'document',
    targetId: id,
    summary: `Uploaded "${input.title}" (${input.docType}) linked to ${targetLabel} — Default: Internal Only.`,
  });
  return id;
}

export async function permanentlyDeleteVaultDocument(params: {
  docRecord: ExportDocument;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  if (params.actorRole !== 'owner' && params.actorRole !== 'admin') {
    throw new Error('Only Super Admin can permanently delete vault documents.');
  }
  await deleteDoc(doc(db, 'documents', params.docRecord.id));
  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'document_deleted',
    targetType: 'document',
    targetId: params.docRecord.id,
    summary: `Permanently deleted document "${params.docRecord.title}" (${params.docRecord.fileName}).`,
  });
}

export async function replaceDocumentVersion(params: {
  docRecord: ExportDocument;
  newFileName: string;
  newFileUrl: string;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  const prevVersion = params.docRecord.version || 1;
  const prevList = Array.isArray(params.docRecord.previousVersions)
    ? params.docRecord.previousVersions
    : [];
  await updateDoc(doc(db, 'documents', params.docRecord.id), {
    fileName: params.newFileName.trim().slice(0, 120),
    fileUrl: params.newFileUrl,
    version: prevVersion + 1,
    previousVersions: [
      ...prevList,
      {
        version: prevVersion,
        fileName: params.docRecord.fileName,
        fileUrl: params.docRecord.fileUrl,
        replacedAt: new Date().toISOString(),
        replacedByName: params.actorName,
      },
    ],
    updatedAt: serverTimestamp(),
  });
  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'document_version_replaced',
    targetType: 'document',
    targetId: params.docRecord.id,
    summary: `Replaced "${params.docRecord.title}" with v${prevVersion + 1} (${params.newFileName}).`,
  });
}

export async function releaseDocumentWithLockCheck(params: {
  docRecord: ExportDocument;
  nextVisible: boolean;
  balanceDueUsd: number;
  overrideReason?: string;
  actorRole: UserRole;
  actorName: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (params.nextVisible && PERMANENTLY_INTERNAL_DOC_TYPES.includes(params.docRecord.docType)) {
    return {
      ok: false,
      error: 'Internal cost sheets and auction purchase invoices can never be released to customers.',
    };
  }
  if (
    params.nextVisible &&
    BALANCE_LOCKED_DOC_TYPES.includes(params.docRecord.docType) &&
    params.balanceDueUsd > 0 &&
    !params.overrideReason?.trim()
  ) {
    return {
      ok: false,
      error: `Cannot release ${params.docRecord.docType.replace(/_/g, ' ')} while balance due ($${params.balanceDueUsd.toLocaleString()}) remains unpaid. Manager override with reason is required.`,
    };
  }

  await updateDoc(doc(db, 'documents', params.docRecord.id), {
    isCustomerVisible: params.nextVisible,
    ...(params.overrideReason?.trim()
      ? {
          overrideReason: params.overrideReason.trim().slice(0, 300),
          overrideByName: params.actorName,
        }
      : {}),
    updatedAt: serverTimestamp(),
  });

  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: params.overrideReason?.trim()
      ? 'document_release_override'
      : 'document_release_toggled',
    targetType: 'document',
    targetId: params.docRecord.id,
    summary: `${params.nextVisible ? 'Released' : 'Revoked'} "${params.docRecord.title}" for ${params.docRecord.orderNumber}${params.overrideReason ? ` (Manager override: ${params.overrideReason})` : ''}.`,
    before: { isCustomerVisible: params.docRecord.isCustomerVisible },
    after: { isCustomerVisible: params.nextVisible },
  });
  return { ok: true };
}

export async function logDocumentCustomerAccess(params: {
  docRecord: ExportDocument;
  viewerUid: string;
  viewerName: string;
  action: 'view' | 'download';
}): Promise<void> {
  const prev = Array.isArray(params.docRecord.viewLogs) ? params.docRecord.viewLogs : [];
  try {
    await updateDoc(doc(db, 'documents', params.docRecord.id), {
      viewLogs: [
        ...prev.slice(-49),
        {
          viewerUid: params.viewerUid,
          viewerName: params.viewerName,
          action: params.action,
          timestamp: new Date().toISOString(),
        },
      ],
    });
  } catch {
    // Non-blocking
  }
}

// =============================================================================
// Finance Reversals, Payment Verification, Expense Approval
// =============================================================================

export async function verifyFinancePayment(params: {
  record: FinanceRecord;
  order?: ExportOrder;
  allFinanceForOrder: FinanceRecord[];
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const batch = writeBatch(db);
  batch.update(doc(db, 'financeRecords', params.record.id), {
    status: 'reconciled',
    reconciled: true,
    verifiedByName: params.actorName,
    verifiedAt: nowIso,
    updatedAt: serverTimestamp(),
  });

  if (params.order) {
    const verifiedPaid =
      params.allFinanceForOrder
        .filter(
          (f) =>
            f.type === 'payment' &&
            (f.reconciled || f.id === params.record.id) &&
            f.status !== 'reversed'
        )
        .reduce((sum, f) => sum + (Number(f.amountUsd) || 0), 0);
    const balanceUsd = Math.max(0, Math.round((params.order.totalCifUsd || 0) - verifiedPaid));
    batch.update(doc(db, 'orders', params.order.id), {
      paidUsd: verifiedPaid,
      balanceUsd,
      ...(balanceUsd === 0 && params.order.milestone === 'payment_pending'
        ? { milestone: 'payment_received' }
        : {}),
      updatedAt: serverTimestamp(),
    });
  }

  await batch.commit();
  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'payment_verified',
    targetType: 'financeRecord',
    targetId: params.record.id,
    summary: `Verified payment ${params.record.referenceCode} ($${params.record.amountUsd.toLocaleString()}) for ${params.record.orderNumber || params.record.counterpartyName}.`,
  });
}

export async function createFinanceReversalEntry(params: {
  original: FinanceRecord;
  reason: string;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  const revId = generateDocumentId('rev');
  const nowDate = new Date().toISOString().slice(0, 10);
  const batch = writeBatch(db);

  batch.update(doc(db, 'financeRecords', params.original.id), {
    status: 'reversed',
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'financeRecords', revId), {
    type: 'reversal',
    referenceCode: `REV-${params.original.referenceCode}`,
    orderId: params.original.orderId,
    orderNumber: params.original.orderNumber,
    counterpartyName: params.original.counterpartyName,
    category: `Reversal of ${params.original.type}`,
    amountUsd: -Math.abs(params.original.amountUsd),
    currency: params.original.currency,
    status: 'reconciled',
    reconciled: true,
    reversedOfId: params.original.id,
    transactionDate: nowDate,
    notes: `Reversal reason: ${params.reason.trim().slice(0, 300)}`,
    archived: false,
    createdByUid: auth.currentUser?.uid || '',
    createdByName: params.actorName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await batch.commit();
  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'finance_entry_reversed',
    targetType: 'financeRecord',
    targetId: params.original.id,
    summary: `Created reversal entry REV-${params.original.referenceCode} (-$${Math.abs(params.original.amountUsd).toLocaleString()}). Reason: ${params.reason}`,
  });
}

export async function approveOwnerExpense(params: {
  record: FinanceRecord;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  await updateDoc(doc(db, 'financeRecords', params.record.id), {
    status: 'paid',
    approvedByOwnerName: params.actorName,
    updatedAt: serverTimestamp(),
  });
  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'expense_approved',
    targetType: 'financeRecord',
    targetId: params.record.id,
    summary: `Owner approved expense ${params.record.referenceCode} ($${params.record.amountUsd.toLocaleString()}).`,
  });
}

// =============================================================================
// HR Private Records, Login Provisioning, Deactivation + Reassignment,
// Daily Attendance, Two-Stage Leave, and PKR Payroll
// =============================================================================

export function subscribeHrPrivate(
  canViewSalaries: boolean,
  onData: (map: Record<string, HrPrivateRecord>) => void
): Unsubscribe {
  if (!canViewSalaries) {
    onData({});
    return () => {};
  }
  return onSnapshot(
    collection(db, 'hrPrivate'),
    (snap) => {
      const map: Record<string, HrPrivateRecord> = {};
      for (const d of snap.docs) {
        map[d.id] = { id: d.id, ...(d.data() as Omit<HrPrivateRecord, 'id'>) };
      }
      onData(map);
    },
    () => onData({})
  );
}

export type StrictHrDepartment =
  | 'Sales'
  | 'Operations & Logistics'
  | 'Finance'
  | 'Management'
  | 'HR';

export function isStaffUserAccount(u: Pick<UserProfile, 'role' | 'archived'>): boolean {
  if (u.archived) return false;
  return isStaffRole(u.role);
}

export function normalizeStrictHrDepartment(
  rawDept?: string,
  role?: PersistedUserRole
): StrictHrDepartment {
  const s = (rawDept || '').trim().toLowerCase();
  if (s.includes('sales')) return 'Sales';
  if (s.includes('operation') || s.includes('logistic')) return 'Operations & Logistics';
  if (s.includes('finance') || s.includes('account')) return 'Finance';
  if (s === 'hr' || s.includes('human resource')) return 'HR';
  if (s.includes('manage') || s.includes('executive') || s.includes('admin')) return 'Management';

  switch (role) {
    case 'sales':
    case 'team_lead':
    case 'sales_manager':
      return 'Sales';
    case 'operations':
      return 'Operations & Logistics';
    case 'accounts':
      return 'Finance';
    case 'hr':
      return 'HR';
    case 'owner':
    case 'admin':
    case 'sub_admin':
    case 'manager':
    case 'management':
    case 'it':
    case 'marketing':
      return 'Management';
    default:
      return 'Sales';
  }
}

export function resolveJobTitleForStaffRole(role?: PersistedUserRole): string {
  switch (role) {
    case 'owner':
    case 'admin':
    case 'sub_admin':
      return 'Super Admin';
    case 'manager':
    case 'management':
      return 'Management';
    case 'operations':
      return 'Operations & Logistics';
    case 'hr':
      return 'Human Resources';
    case 'accounts':
      return 'Accountant';
    case 'team_lead':
      return 'Sales Team Lead';
    case 'sales_manager':
      return 'Senior Sales Manager';
    case 'sales':
      return 'Sales Executive';
    case 'marketing':
      return 'Marketing Specialist';
    case 'it':
      return 'IT Administrator';
    default:
      return 'Sales Executive';
  }
}

export function findMatchingHrEmployeeForUser(
  user: Pick<UserProfile, 'uid' | 'email'>,
  existingEmployees: HrEmployee[]
): HrEmployee | undefined {
  const lowerEmail = (user.email || '').trim().toLowerCase();
  return existingEmployees.find(
    (e) =>
      e.authUid === user.uid ||
      e.id === user.uid ||
      (lowerEmail.length > 0 && (e.email || '').trim().toLowerCase() === lowerEmail)
  );
}

export async function syncStaffFromUsersToHr(params: {
  users: UserProfile[];
  existingEmployees: HrEmployee[];
  actorRole: UserRole;
  actorName: string;
}): Promise<{ createdCount: number; updatedCount: number }> {
  const staffUsers = params.users.filter(
    (u) => !u.archived && isStaffRole(u.role) && Boolean((u.email || '').trim())
  );

  if (staffUsers.length === 0) {
    return { createdCount: 0, updatedCount: 0 };
  }

  const runningRoster: HrEmployee[] = [...params.existingEmployees];
  let createdCount = 0;
  let updatedCount = 0;
  const todayStr = new Date().toISOString().slice(0, 10);

  let batch = writeBatch(db);
  let opCount = 0;
  const flushIfNeeded = async () => {
    if (opCount >= 350) {
      await batch.commit();
      batch = writeBatch(db);
      opCount = 0;
    }
  };

  for (const u of staffUsers) {
    const cleanEmail = u.email.trim().toLowerCase();
    const cleanName = (u.displayName || cleanEmail.split('@')[0] || 'Staff Member').trim();
    const strictDept = normalizeStrictHrDepartment(u.department, u.role);
    const derivedTitle = resolveJobTitleForStaffRole(u.role);
    const targetStatus: HrEmployee['status'] =
      u.accountStatus === 'suspended' ? 'inactive' : 'active';
    const existing = findMatchingHrEmployeeForUser(u, runningRoster);

    if (!existing) {
      const code =
        (u.employeeCode || '').trim() && /^EMP-\d{3,}$/i.test((u.employeeCode || '').trim())
          ? (u.employeeCode || '').trim().toUpperCase()
          : generateNextEmployeeCode(runningRoster);
      const joinedDate =
        typeof u.createdAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(u.createdAt)
          ? u.createdAt.slice(0, 10)
          : todayStr;

      batch.set(
        doc(db, 'hrEmployees', u.uid),
        {
          authUid: u.uid,
          employeeCode: code,
          fullName: cleanName,
          email: cleanEmail,
          phone: (u.phone || '').trim(),
          department: strictDept,
          jobTitle: derivedTitle,
          role: u.role,
          teamLeadUid: u.teamLeadUid || '',
          teamLeadName: u.reportingManagerName || '',
          status: targetStatus,
          baseSalaryUsd: 0,
          baseSalaryPkr: 0,
          commissionRatePct: 0,
          commissionTier: 'Standard',
          perVehicleCommissionPkr: 0,
          commissionPerVehicle: 0,
          commissionEarnedPkr: 0,
          commissionEarned: 0,
          cnicDocStatus: 'missing',
          offerLetterStatus: 'pending',
          contractStatus: 'pending',
          attendanceDaysThisMonth: 0,
          leaveDaysRemaining: 24,
          annualLeaveBalance: 14,
          sickLeaveBalance: 6,
          casualLeaveBalance: 4,
          performanceRating: 0,
          joinedDate,
          notes: '',
          archived: targetStatus === 'inactive',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      opCount++;

      // Backfill employeeCode & strict department onto users/{uid} without touching credentials
      if (!u.employeeCode || u.department !== strictDept) {
        batch.set(
          doc(db, 'users', u.uid),
          {
            employeeCode: code,
            department: strictDept,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        opCount++;
      }

      batch.set(
        doc(db, 'staffByEmail', cleanEmail),
        {
          uid: u.uid,
          email: cleanEmail,
          displayName: cleanName,
          role: u.role,
          department: strictDept,
          employeeCode: code,
          reportingManagerName: u.reportingManagerName || '',
          accountStatus: targetStatus === 'inactive' ? 'suspended' : 'active',
          archived: targetStatus === 'inactive',
          ...(u.permissions ? { permissions: u.permissions } : {}),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      opCount++;

      runningRoster.push({
        id: u.uid,
        authUid: u.uid,
        employeeCode: code,
        fullName: cleanName,
        email: cleanEmail,
        phone: (u.phone || '').trim(),
        department: strictDept,
        jobTitle: derivedTitle,
        role: u.role,
        teamLeadUid: u.teamLeadUid || '',
        teamLeadName: u.reportingManagerName || '',
        status: targetStatus,
        baseSalaryUsd: 0,
        baseSalaryPkr: 0,
        commissionRatePct: 0,
        commissionTier: 'Standard',
        perVehicleCommissionPkr: 0,
        commissionPerVehicle: 0,
        commissionEarnedPkr: 0,
        commissionEarned: 0,
        attendanceDaysThisMonth: 0,
        leaveDaysRemaining: 24,
        performanceRating: 0,
        joinedDate,
        notes: '',
      });
      createdCount++;
      await flushIfNeeded();
    } else {
      // Refresh drifted role, department, name, manager, or status from Users & Roles
      const desiredStatus: HrEmployee['status'] =
        u.accountStatus === 'suspended'
          ? 'inactive'
          : existing.status === 'on_leave'
            ? 'on_leave'
            : 'active';
      const needsSync =
        existing.authUid !== u.uid ||
        existing.role !== u.role ||
        existing.fullName !== cleanName ||
        normalizeStrictHrDepartment(existing.department, existing.role) !== strictDept ||
        existing.status !== desiredStatus ||
        (u.reportingManagerName && existing.teamLeadName !== u.reportingManagerName) ||
        (u.teamLeadUid && existing.teamLeadUid !== u.teamLeadUid);

      if (needsSync) {
        batch.set(
          doc(db, 'hrEmployees', existing.id),
          {
            authUid: u.uid,
            fullName: cleanName,
            email: cleanEmail,
            role: u.role,
            jobTitle: existing.role !== u.role ? derivedTitle : existing.jobTitle || derivedTitle,
            department: strictDept,
            ...(u.teamLeadUid !== undefined ? { teamLeadUid: u.teamLeadUid || '' } : {}),
            ...(u.reportingManagerName !== undefined
              ? { teamLeadName: u.reportingManagerName || '' }
              : {}),
            status: desiredStatus,
            archived: desiredStatus === 'inactive',
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        opCount++;
        updatedCount++;
        await flushIfNeeded();
      }
    }
  }

  if (opCount > 0) {
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'hrEmployees');
    }

    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'hr_sync_staff_from_users',
      targetType: 'hrEmployee',
      targetId: 'batch-sync',
      summary: `Synced staff from Users & Roles to Human Resources (${createdCount} created, ${updatedCount} updated).`,
      after: { createdCount, updatedCount },
    });
  }

  return { createdCount, updatedCount };
}

export async function syncUserRoleChangeToHr(params: {
  user: UserProfile;
  updates: {
    role: PersistedUserRole;
    email?: string;
    department?: string;
    employeeCode?: string;
    reportingManagerName?: string;
    teamLeadUid?: string;
    accountStatus?: UserProfile['accountStatus'];
  };
  existingEmployees: HrEmployee[];
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  const { user, updates, existingEmployees } = params;
  const existing = findMatchingHrEmployeeForUser(user, existingEmployees);
  const nextIsStaff = isStaffRole(updates.role);

  if (nextIsStaff) {
    const cleanEmail = (updates.email || user.email || '').trim().toLowerCase();
    const cleanName = (user.displayName || cleanEmail.split('@')[0] || 'Staff Member').trim();
    const strictDept = normalizeStrictHrDepartment(updates.department || user.department, updates.role);
    const jobTitle = resolveJobTitleForStaffRole(updates.role);
    const nextStatus: HrEmployee['status'] =
      updates.accountStatus === 'suspended'
        ? 'inactive'
        : existing?.status === 'on_leave'
          ? 'on_leave'
          : 'active';

    const targetId = existing?.id || user.uid;
    const empCode =
      (updates.employeeCode || existing?.employeeCode || user.employeeCode || '').trim() ||
      generateNextEmployeeCode(existingEmployees);
    const todayStr = new Date().toISOString().slice(0, 10);

    const payload: Record<string, unknown> = {
      authUid: user.uid,
      employeeCode: empCode,
      fullName: cleanName,
      email: cleanEmail,
      phone: (existing?.phone || user.phone || '').trim(),
      department: strictDept,
      jobTitle,
      role: updates.role,
      teamLeadUid: updates.teamLeadUid ?? existing?.teamLeadUid ?? user.teamLeadUid ?? '',
      teamLeadName:
        updates.reportingManagerName ??
        existing?.teamLeadName ??
        user.reportingManagerName ??
        '',
      status: nextStatus,
      archived: nextStatus === 'inactive',
      updatedAt: serverTimestamp(),
    };

    if (!existing) {
      payload.baseSalaryUsd = 0;
      payload.baseSalaryPkr = 0;
      payload.commissionRatePct = 0;
      payload.commissionTier = 'Standard';
      payload.perVehicleCommissionPkr = 0;
      payload.commissionPerVehicle = 0;
      payload.commissionEarnedPkr = 0;
      payload.commissionEarned = 0;
      payload.cnicDocStatus = 'missing';
      payload.offerLetterStatus = 'pending';
      payload.contractStatus = 'pending';
      payload.attendanceDaysThisMonth = 0;
      payload.leaveDaysRemaining = 24;
      payload.annualLeaveBalance = 14;
      payload.sickLeaveBalance = 6;
      payload.casualLeaveBalance = 4;
      payload.performanceRating = 0;
      payload.joinedDate = todayStr;
      payload.notes = '';
      payload.createdAt = serverTimestamp();
    }

    try {
      await setDoc(doc(db, 'hrEmployees', targetId), payload, { merge: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `hrEmployees/${targetId}`);
    }
  } else if (existing && !existing.archived) {
    // Demoted from staff role to Buyer / Customer or Trade Dealer — archive HR roster record cleanly
    try {
      await setDoc(
        doc(db, 'hrEmployees', existing.id),
        {
          status: 'inactive',
          archived: true,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `hrEmployees/${existing.id}`);
    }
  }
}

export async function createEmployeeWithRealLogin(params: {
  existingEmployees: HrEmployee[];
  existingUsers?: UserProfile[];
  employeeCode?: string;
  fullName: string;
  email: string;
  phone: string;
  cnic: string;
  homeAddress: string;
  joinedDate: string;
  department: string;
  jobTitle: string;
  role: PersistedUserRole;
  teamLeadUid?: string;
  teamLeadName?: string;
  baseSalaryPkr: number;
  fxPkrPerUsd: number;
  commissionRatePct?: number;
  commissionTier?: string;
  perVehicleCommissionPkr: number;
  commissionEarnedPkr?: number;
  status?: HrEmployee['status'];
  bankName?: string;
  bankAccountNumber?: string;
  iban?: string;
  cnicDocStatus?: HrEmployee['cnicDocStatus'];
  offerLetterStatus?: HrEmployee['offerLetterStatus'];
  contractStatus?: HrEmployee['contractStatus'];
  notes?: string;
  actorRole: UserRole;
  actorName: string;
}): Promise<{ employeeId: string; authUid: string; employeeCode: string; resetEmailSent: boolean }> {
  const cleanEmail = params.email.trim().toLowerCase();
  const existingUser = (params.existingUsers || []).find(
    (u) => !u.archived && (u.email || '').trim().toLowerCase() === cleanEmail
  );

  // 1. If user already exists in Users & Roles, link without disrupting credentials; otherwise provision Auth login
  let authUid = existingUser?.uid || '';
  let resetEmailSent = false;
  if (!authUid) {
    const provisioned = await provisionEmployeeAuthAccount(cleanEmail);
    authUid = provisioned.uid;
    resetEmailSent = provisioned.resetEmailSent;
  }

  const employeeId = authUid;
  const employeeCode =
    (params.employeeCode || '').trim() || generateNextEmployeeCode(params.existingEmployees);
  const baseSalaryUsd = Math.round((params.baseSalaryPkr || 0) / Math.max(1, params.fxPkrPerUsd || 278));
  const perVehicleCommPkr = Math.max(0, Math.round(Number(params.perVehicleCommissionPkr) || 0));
  const earnedCommPkr = Math.max(0, Math.round(Number(params.commissionEarnedPkr) || 0));
  const empStatus: HrEmployee['status'] = params.status || 'active';

  const batch = writeBatch(db);
  // 2. Write or merge Users & Roles document (preserving login credentials for existing accounts)
  batch.set(
    doc(db, 'users', authUid),
    {
      uid: authUid,
      email: cleanEmail,
      displayName: params.fullName.trim(),
      role: params.role,
      department: params.department,
      employeeCode,
      reportingManagerName: params.teamLeadName || '',
      teamLeadUid: params.teamLeadUid || '',
      accountStatus: empStatus === 'inactive' ? 'suspended' : 'active',
      phone: params.phone.trim(),
      verified: true,
      archived: empStatus === 'inactive',
      ...(!existingUser
        ? {
            companyName: 'Auzio Traders',
            country: 'Pakistan',
            defaultPortId: 'southampton-uk',
            consigneeAddress: '',
            assignedRepName: '',
            assignedRepEmail: '',
            createdAt: serverTimestamp(),
          }
        : {}),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  // 2b. Write email-keyed staff role lookup index for safe Firestore Rules resolution
  if (cleanEmail.includes('@')) {
    batch.set(
      doc(db, 'staffByEmail', cleanEmail),
      {
        uid: authUid,
        email: cleanEmail,
        displayName: params.fullName.trim(),
        role: params.role,
        department: params.department,
        employeeCode,
        reportingManagerName: params.teamLeadName || '',
        accountStatus: empStatus === 'inactive' ? 'suspended' : 'active',
        archived: empStatus === 'inactive',
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  // 3. Write HR Employee public roster doc
  batch.set(
    doc(db, 'hrEmployees', employeeId),
    {
      authUid,
      employeeCode,
      fullName: params.fullName.trim(),
      email: cleanEmail,
      phone: params.phone.trim(),
      department: params.department,
      jobTitle: params.jobTitle.trim(),
      role: params.role,
      teamLeadUid: params.teamLeadUid || '',
      teamLeadName: params.teamLeadName || '',
      status: empStatus,
      baseSalaryUsd,
      baseSalaryPkr: Math.round(params.baseSalaryPkr || 0),
      commissionRatePct: Number(params.commissionRatePct) || 0,
      commissionTier: (params.commissionTier || 'Standard').trim().slice(0, 60),
      perVehicleCommissionPkr: perVehicleCommPkr,
      commissionPerVehicle: perVehicleCommPkr,
      commissionEarnedPkr: earnedCommPkr,
      commissionEarned: earnedCommPkr,
      cnicDocStatus: params.cnicDocStatus || (params.cnic.trim() ? 'uploaded' : 'missing'),
      offerLetterStatus: params.offerLetterStatus || 'pending',
      contractStatus: params.contractStatus || 'pending',
      attendanceDaysThisMonth: 0,
      leaveDaysRemaining: 24,
      annualLeaveBalance: 14,
      sickLeaveBalance: 6,
      casualLeaveBalance: 4,
      performanceRating: 0,
      joinedDate: params.joinedDate,
      notes: (params.notes || '').trim().slice(0, 600),
      archived: empStatus === 'inactive',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  // 4. Write Restricted HR Private doc (CNIC, address, PKR salary, bank/IBAN)
  batch.set(
    doc(db, 'hrPrivate', employeeId),
    {
      cnic: params.cnic.trim().slice(0, 32),
      homeAddress: params.homeAddress.trim().slice(0, 240),
      baseSalaryPkr: Math.round(params.baseSalaryPkr || 0),
      bankName: (params.bankName || '').trim().slice(0, 80),
      bankAccountNumber: (params.bankAccountNumber || '').trim().slice(0, 60),
      iban: (params.iban || params.bankAccountNumber || '').trim().slice(0, 60),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `hrEmployees/${employeeId}`);
  }
  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: existingUser ? 'employee_linked_from_users' : 'employee_created_with_login',
    targetType: 'hrEmployee',
    targetId: employeeId,
    summary: `${existingUser ? 'Linked existing user' : 'Created employee'} ${params.fullName} (${employeeCode}, role: ${params.role}, commission: PKR ${perVehicleCommPkr}/vehicle).`,
    after: { employeeCode, role: params.role, department: params.department, perVehicleCommissionPkr: perVehicleCommPkr },
  });

  return { employeeId, authUid, employeeCode, resetEmailSent };
}

export async function updateEmployeeAndSyncRole(params: {
  employee: HrEmployee;
  updates: Partial<HrEmployee>;
  privateUpdates?: Partial<HrPrivateRecord>;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  const userUid = params.employee.authUid || params.employee.id;
  const nextStatus = params.updates.status ?? params.employee.status ?? 'active';
  const nextRole = params.updates.role ?? params.employee.role ?? 'sales';
  const nextDept = params.updates.department ?? params.employee.department ?? 'Sales';
  const nextName = (params.updates.fullName ?? params.employee.fullName ?? '').trim();
  const nextCode = (params.updates.employeeCode ?? params.employee.employeeCode ?? '').trim();
  const nextEmail = (params.updates.email ?? params.employee.email ?? '').trim().toLowerCase();

  const mirroredPerVehicle =
    params.updates.perVehicleCommissionPkr !== undefined
      ? Math.max(0, Math.round(Number(params.updates.perVehicleCommissionPkr) || 0))
      : params.updates.commissionPerVehicle !== undefined
        ? Math.max(0, Math.round(Number(params.updates.commissionPerVehicle) || 0))
        : undefined;
  const mirroredEarned =
    params.updates.commissionEarnedPkr !== undefined
      ? Math.max(0, Math.round(Number(params.updates.commissionEarnedPkr) || 0))
      : params.updates.commissionEarned !== undefined
        ? Math.max(0, Math.round(Number(params.updates.commissionEarned) || 0))
        : undefined;

  const sanitizedUpdates: Partial<HrEmployee> = {
    ...params.updates,
    ...(params.updates.email !== undefined ? { email: nextEmail } : {}),
    ...(params.updates.employeeCode !== undefined ? { employeeCode: nextCode } : {}),
    ...(mirroredPerVehicle !== undefined
      ? { perVehicleCommissionPkr: mirroredPerVehicle, commissionPerVehicle: mirroredPerVehicle }
      : {}),
    ...(mirroredEarned !== undefined
      ? { commissionEarnedPkr: mirroredEarned, commissionEarned: mirroredEarned }
      : {}),
  };

  const hasUserSyncedFieldChanges =
    (params.updates.role !== undefined && params.updates.role !== params.employee.role) ||
    (params.updates.fullName !== undefined && nextName !== (params.employee.fullName || '').trim()) ||
    (params.updates.email !== undefined && nextEmail !== (params.employee.email || '').trim().toLowerCase()) ||
    (params.updates.department !== undefined && params.updates.department !== params.employee.department) ||
    (params.updates.status !== undefined && params.updates.status !== params.employee.status) ||
    (params.updates.employeeCode !== undefined && nextCode !== (params.employee.employeeCode || '').trim()) ||
    (params.updates.phone !== undefined && params.updates.phone !== (params.employee.phone || '')) ||
    (params.updates.teamLeadUid !== undefined && params.updates.teamLeadUid !== (params.employee.teamLeadUid || '')) ||
    (params.updates.teamLeadName !== undefined && params.updates.teamLeadName !== (params.employee.teamLeadName || ''));

  const batch = writeBatch(db);
  // Always include base required fields so saving an auto-synced user creates a complete hrEmployees doc cleanly
  batch.set(
    doc(db, 'hrEmployees', params.employee.id),
    {
      authUid: userUid,
      employeeCode: nextCode,
      fullName: nextName,
      email: nextEmail,
      department: nextDept,
      jobTitle: params.updates.jobTitle ?? params.employee.jobTitle ?? resolveJobTitleForStaffRole(nextRole),
      role: nextRole,
      status: nextStatus,
      archived: nextStatus === 'inactive',
      joinedDate: params.updates.joinedDate ?? params.employee.joinedDate ?? new Date().toISOString().slice(0, 10),
      leaveDaysRemaining: params.employee.leaveDaysRemaining ?? 24,
      annualLeaveBalance: params.employee.annualLeaveBalance ?? 14,
      sickLeaveBalance: params.employee.sickLeaveBalance ?? 6,
      casualLeaveBalance: params.employee.casualLeaveBalance ?? 4,
      ...sanitizedUpdates,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  // Sync shared staff fields (including work email & employee number) back to Users & Roles only when those fields actually changed
  if (hasUserSyncedFieldChanges) {
    batch.set(
      doc(db, 'users', userUid),
      {
        ...(params.updates.role ? { role: params.updates.role } : {}),
        ...(params.updates.fullName ? { displayName: params.updates.fullName } : {}),
        ...(params.updates.email !== undefined && nextEmail ? { email: nextEmail } : {}),
        ...(params.updates.department ? { department: params.updates.department } : {}),
        ...(params.updates.employeeCode !== undefined && nextCode ? { employeeCode: nextCode } : {}),
        ...(params.updates.phone !== undefined ? { phone: params.updates.phone } : {}),
        ...(params.updates.teamLeadUid !== undefined ? { teamLeadUid: params.updates.teamLeadUid } : {}),
        ...(params.updates.teamLeadName !== undefined
          ? { reportingManagerName: params.updates.teamLeadName }
          : {}),
        ...(params.updates.status
          ? {
              accountStatus: params.updates.status === 'inactive' ? 'suspended' : 'active',
              archived: params.updates.status === 'inactive',
            }
          : {}),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    if (nextEmail && nextEmail.includes('@')) {
      batch.set(
        doc(db, 'staffByEmail', nextEmail),
        {
          uid: userUid,
          email: nextEmail,
          displayName: nextName,
          role: nextRole,
          department: nextDept,
          employeeCode: nextCode,
          accountStatus: nextStatus === 'inactive' ? 'suspended' : 'active',
          archived: nextStatus === 'inactive',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  }

  if (params.privateUpdates) {
    batch.set(
      doc(db, 'hrPrivate', params.employee.id),
      {
        ...params.privateUpdates,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `hrEmployees/${params.employee.id}`);
  }
  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'employee_updated',
    targetType: 'hrEmployee',
    targetId: params.employee.id,
    summary: `Updated employee ${nextName} (${nextCode})${params.updates.role ? ` — role set to ${params.updates.role}` : ''}.`,
    before: {
      employeeCode: params.employee.employeeCode,
      email: params.employee.email,
      role: params.employee.role,
      status: params.employee.status,
      department: params.employee.department,
      perVehicleCommissionPkr: params.employee.perVehicleCommissionPkr ?? 0,
      commissionEarnedPkr: params.employee.commissionEarnedPkr ?? params.employee.commissionEarned ?? 0,
      commissionRatePct: params.employee.commissionRatePct ?? 0,
      commissionTier: params.employee.commissionTier || 'Standard',
    },
    after: {
      employeeCode: nextCode,
      email: nextEmail,
      role: nextRole,
      status: nextStatus,
      department: nextDept,
      perVehicleCommissionPkr:
        mirroredPerVehicle ?? params.employee.perVehicleCommissionPkr ?? 0,
      commissionEarnedPkr:
        mirroredEarned ?? params.employee.commissionEarnedPkr ?? params.employee.commissionEarned ?? 0,
      commissionRatePct:
        params.updates.commissionRatePct ?? params.employee.commissionRatePct ?? 0,
      commissionTier:
        params.updates.commissionTier ?? params.employee.commissionTier ?? 'Standard',
    },
  });
}

export async function zeroAllEmployeeCommissions(params: {
  actorRole: UserRole;
  actorName: string;
}): Promise<{ totalEmployees: number; updatedCount: number }> {
  let snapshot;
  try {
    snapshot = await getDocs(collection(db, 'hrEmployees'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'hrEmployees');
    throw error;
  }

  const docs = snapshot.docs;
  const totalEmployees = docs.length;
  if (totalEmployees === 0) {
    return { totalEmployees: 0, updatedCount: 0 };
  }

  const CHUNK_SIZE = 400;
  let updatedCount = 0;

  for (let i = 0; i < docs.length; i += CHUNK_SIZE) {
    const chunk = docs.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const empDoc of chunk) {
      batch.set(
        doc(db, 'hrEmployees', empDoc.id),
        {
          perVehicleCommissionPkr: 0,
          commissionPerVehicle: 0,
          commissionRatePct: 0,
          commissionEarnedPkr: 0,
          commissionEarned: 0,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      updatedCount++;
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'hrEmployees');
    }
  }

  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'hr_zero_all_commissions',
    targetType: 'hrEmployee',
    targetId: 'bulk-zero-commissions',
    summary: `Reset per-vehicle commission rates and earned commissions to PKR 0 across ${updatedCount} employee record(s).`,
    after: { totalEmployees, updatedCount },
  });

  return { totalEmployees, updatedCount };
}

export async function deactivateEmployeeAndReassign(params: {
  employee: HrEmployee;
  targetRep?: UserProfile | null;
  users: UserProfile[];
  orders: ExportOrder[];
  actorRole: UserRole;
  actorName: string;
}): Promise<{ reassignedCustomers: number; reassignedOrders: number }> {
  const empUid = params.employee.authUid || params.employee.id;
  const batch = writeBatch(db);

  // 1. Deactivate HR record (kept visible under Deactivated filter) & suspend login immediately
  batch.set(
    doc(db, 'hrEmployees', params.employee.id),
    { status: 'inactive', archived: false, updatedAt: serverTimestamp() },
    { merge: true }
  );
  batch.set(
    doc(db, 'users', empUid),
    { accountStatus: 'suspended', archived: true, updatedAt: serverTimestamp() },
    { merge: true }
  );

  let reassignedCustomers = 0;
  let reassignedOrders = 0;

  if (params.targetRep) {
    for (const u of params.users) {
      if (
        (u.role === 'customer' || u.role === 'dealer') &&
        (u.assignedRepUid === empUid ||
          u.assignedRepEmail?.toLowerCase() === params.employee.email.toLowerCase())
      ) {
        batch.update(doc(db, 'users', u.uid), {
          assignedRepUid: params.targetRep.uid,
          assignedRepName: params.targetRep.displayName,
          assignedRepEmail: params.targetRep.email,
          updatedAt: serverTimestamp(),
        });
        reassignedCustomers++;
      }
    }

    for (const ord of params.orders) {
      if (
        ord.milestone !== 'completed' &&
        (ord.assignedRepUid === empUid ||
          ord.assignedRepName?.toLowerCase() === params.employee.fullName.toLowerCase())
      ) {
        batch.update(doc(db, 'orders', ord.id), {
          assignedRepUid: params.targetRep.uid,
          assignedRepName: params.targetRep.displayName,
          updatedAt: serverTimestamp(),
        });
        reassignedOrders++;
      }
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `hrEmployees/${params.employee.id}`);
  }
  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'employee_deactivated',
    targetType: 'hrEmployee',
    targetId: params.employee.id,
    summary: `Deactivated ${params.employee.fullName} (${params.employee.employeeCode}). Suspended login.${params.targetRep ? ` Reassigned ${reassignedCustomers} customer(s) & ${reassignedOrders} open order(s) to ${params.targetRep.displayName}.` : ''}`,
    before: { status: params.employee.status },
    after: { status: 'inactive', reassignedTo: params.targetRep?.displayName || 'None' },
  });

  return { reassignedCustomers, reassignedOrders };
}

export async function permanentlyDeleteEmployeeAndRevokeAccess(params: {
  employee: HrEmployee;
  users: UserProfile[];
  orders: ExportOrder[];
  actorRole: UserRole;
  actorName: string;
}): Promise<{ preservedOrdersCount: number; removedUserDocs: number }> {
  const empEmailLower = (params.employee.email || '').trim().toLowerCase();
  const empUid = params.employee.authUid || params.employee.id;
  const currentAuthUid = auth.currentUser?.uid || '';

  if (empEmailLower === 'techhub.wali@gmail.com' || empUid === currentAuthUid) {
    throw new Error('Cannot permanently delete the primary Super Admin owner account.');
  }

  const batch = writeBatch(db);

  // 1. Permanently delete HR directory & private HR documents
  batch.delete(doc(db, 'hrEmployees', params.employee.id));
  batch.delete(doc(db, 'hrPrivate', params.employee.id));

  // 2. Remove linked staff account(s) from Users & Roles so login access is revoked
  const userIdsToDelete = new Set<string>();
  for (const u of params.users) {
    const isBuyer = u.role === 'customer' || u.role === 'dealer';
    const isProtectedOwner =
      u.uid === currentAuthUid || (u.email || '').trim().toLowerCase() === 'techhub.wali@gmail.com';
    if (isBuyer || isProtectedOwner) continue;
    if (
      u.uid === empUid ||
      u.uid === params.employee.id ||
      (empEmailLower && (u.email || '').trim().toLowerCase() === empEmailLower)
    ) {
      userIdsToDelete.add(u.uid);
    }
  }
  if (empUid && empUid !== currentAuthUid && !userIdsToDelete.has(empUid)) {
    userIdsToDelete.add(empUid);
  }
  for (const uid of userIdsToDelete) {
    batch.delete(doc(db, 'users', uid));
  }

  // 3. Preserve historical order records intact, updating assignee label to 'Former Employee'
  let preservedOrdersCount = 0;
  for (const ord of params.orders) {
    if (
      ord.assignedRepUid === empUid ||
      ord.assignedRepUid === params.employee.id ||
      (ord.assignedRepName &&
        ord.assignedRepName.trim().toLowerCase() === params.employee.fullName.trim().toLowerCase())
    ) {
      batch.update(doc(db, 'orders', ord.id), {
        assignedRepUid: '',
        assignedRepName: 'Former Employee',
        updatedAt: serverTimestamp(),
      });
      preservedOrdersCount++;
    }
  }

  // 4. Preserve customer accounts intact, marking former assignee cleanly
  for (const u of params.users) {
    if (
      (u.role === 'customer' || u.role === 'dealer') &&
      (u.assignedRepUid === empUid ||
        (empEmailLower && (u.assignedRepEmail || '').trim().toLowerCase() === empEmailLower))
    ) {
      batch.update(doc(db, 'users', u.uid), {
        assignedRepUid: '',
        assignedRepName: 'Former Employee',
        assignedRepEmail: '',
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `hrEmployees/${params.employee.id}`);
  }

  // 5. Remove any pending staff invitations for this email (best effort)
  if (empEmailLower) {
    try {
      const invSnap = await getDocs(
        query(collection(db, 'staffInvitations'), where('officialEmail', '==', empEmailLower))
      );
      if (!invSnap.empty) {
        const invBatch = writeBatch(db);
        invSnap.docs.forEach((d) => invBatch.delete(d.ref));
        await invBatch.commit();
      }
    } catch {
      // Ignore if no invitations match
    }
  }

  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'employee_permanently_deleted',
    targetType: 'hrEmployee',
    targetId: params.employee.id,
    summary: `Permanently deleted employee ${params.employee.fullName} (${params.employee.employeeCode}) from HR directory and revoked Users & Roles access. Preserved ${preservedOrdersCount} historical order(s) under 'Former Employee'.`,
    before: {
      employeeCode: params.employee.employeeCode,
      fullName: params.employee.fullName,
      email: params.employee.email,
      role: params.employee.role,
    },
    after: { deleted: true, preservedOrdersCount },
  });

  return { preservedOrdersCount, removedUserDocs: userIdsToDelete.size };
}

export function subscribeHrAttendance(
  canView: boolean,
  onData: (items: HrAttendanceRecord[]) => void,
  employeeUid?: string
): Unsubscribe {
  if (!canView) {
    onData([]);
    return () => {};
  }
  const q = employeeUid
    ? query(collection(db, 'hrAttendance'), where('employeeUid', '==', employeeUid))
    : collection(db, 'hrAttendance');
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<HrAttendanceRecord, 'id'>) }))
        .sort((a, b) => b.date.localeCompare(a.date));
      onData(list);
    },
    () => onData([])
  );
}

export async function recordDailyAttendanceCheckIn(params: {
  employeeId: string;
  employeeUid: string;
  employeeName: string;
}): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const id = `${params.employeeUid}_${today}`;
  const nowIso = new Date().toISOString();
  const hour = new Date().getHours();
  await setDoc(
    doc(db, 'hrAttendance', id),
    {
      employeeId: params.employeeId,
      employeeUid: params.employeeUid,
      employeeName: params.employeeName,
      date: today,
      checkInAt: nowIso,
      status: hour >= 10 ? 'late' : 'present',
      createdAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function recordDailyAttendanceCheckOut(employeeUid: string): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const id = `${employeeUid}_${today}`;
  await setDoc(
    doc(db, 'hrAttendance', id),
    {
      checkOutAt: new Date().toISOString(),
    },
    { merge: true }
  );
}

export async function updateLeaveRequestStage(params: {
  leave: HrLeaveRequest;
  decision: 'team_lead_approved' | 'approved' | 'rejected';
  employee?: HrEmployee;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'hrLeaveRequests', params.leave.id), {
    status: params.decision,
    ...(params.decision === 'team_lead_approved'
      ? { teamLeadApprovedBy: params.actorName }
      : { reviewedByName: params.actorName }),
    updatedAt: serverTimestamp(),
  });

  if (params.decision === 'approved' && params.employee) {
    const field =
      params.leave.leaveType === 'sick'
        ? 'sickLeaveBalance'
        : params.leave.leaveType === 'casual'
          ? 'casualLeaveBalance'
          : 'annualLeaveBalance';
    const currentBal =
      params.leave.leaveType === 'sick'
        ? params.employee.sickLeaveBalance ?? 6
        : params.leave.leaveType === 'casual'
          ? params.employee.casualLeaveBalance ?? 4
          : params.employee.annualLeaveBalance ?? 14;
    batch.update(doc(db, 'hrEmployees', params.employee.id), {
      [field]: Math.max(0, currentBal - (params.leave.days || 1)),
      leaveDaysRemaining: Math.max(
        0,
        (params.employee.leaveDaysRemaining || 0) - (params.leave.days || 1)
      ),
      updatedAt: serverTimestamp(),
    });
  }

  await batch.commit();
  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: `leave_${params.decision}`,
    targetType: 'hrLeaveRequest',
    targetId: params.leave.id,
    summary: `${params.actorName} marked ${params.leave.employeeName}'s ${params.leave.leaveType} leave (${params.leave.days}d) as ${params.decision}.`,
  });
}

export function subscribePayrollRuns(
  canView: boolean,
  onData: (runs: HrPayrollRun[]) => void
): Unsubscribe {
  if (!canView) {
    onData([]);
    return () => {};
  }
  return onSnapshot(
    collection(db, 'payrollRuns'),
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<HrPayrollRun, 'id'>) }))
        .sort((a, b) => b.month.localeCompare(a.month));
      onData(list);
    },
    () => onData([])
  );
}

export async function runMonthlyPayrollAndPostExpense(params: {
  month: string; // YYYY-MM
  employee: HrEmployee;
  baseSalaryPkr: number;
  commissionPkr: number;
  deductionsPkr: number;
  fxPkrPerUsd: number;
  postToAccounts: boolean;
  actorRole: UserRole;
  actorName: string;
}): Promise<string> {
  const id = `pay-${params.month}-${params.employee.id}`;
  const netPayPkr = Math.max(
    0,
    Math.round(params.baseSalaryPkr + params.commissionPkr - params.deductionsPkr)
  );
  const netPayUsd = Math.round(netPayPkr / Math.max(1, params.fxPkrPerUsd || 278));
  let postedExpenseId = '';

  const batch = writeBatch(db);
  if (params.postToAccounts) {
    postedExpenseId = generateDocumentId('fin');
    batch.set(doc(db, 'financeRecords', postedExpenseId), {
      type: 'expense',
      referenceCode: `PAY-${params.month}-${params.employee.employeeCode}`,
      orderId: '',
      orderNumber: '',
      counterpartyName: params.employee.fullName,
      category: 'Payroll & Commissions (PKR)',
      amountUsd: netPayUsd,
      nativeAmount: netPayPkr,
      lockedExchangeRate: params.fxPkrPerUsd || 278,
      currency: 'PKR',
      status: 'paid',
      reconciled: true,
      transactionDate: new Date().toISOString().slice(0, 10),
      notes: `Monthly payroll ${params.month} — Base PKR ${params.baseSalaryPkr.toLocaleString()} + Commission PKR ${params.commissionPkr.toLocaleString()} - Deductions PKR ${params.deductionsPkr.toLocaleString()}`,
      archived: false,
      createdByUid: auth.currentUser?.uid || '',
      createdByName: params.actorName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(
    doc(db, 'payrollRuns', id),
    {
      month: params.month,
      employeeId: params.employee.id,
      employeeName: params.employee.fullName,
      employeeCode: params.employee.employeeCode,
      baseSalaryPkr: Math.round(params.baseSalaryPkr),
      commissionPkr: Math.round(params.commissionPkr),
      deductionsPkr: Math.round(params.deductionsPkr),
      netPayPkr,
      fxPkrPerUsd: params.fxPkrPerUsd || 278,
      status: params.postToAccounts ? 'paid' : 'approved',
      postedExpenseId,
      createdAt: serverTimestamp(),
    },
    { merge: true }
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `payrollRuns/${id}`);
  }
  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'payroll_processed',
    targetType: 'payrollRun',
    targetId: id,
    summary: `Processed ${params.month} payroll for ${params.employee.fullName}: PKR ${netPayPkr.toLocaleString()}${params.postToAccounts ? ' (posted to Accounts)' : ''}.`,
  });

  return id;
}

export async function updatePayrollRunCommission(params: {
  run: HrPayrollRun;
  commissionPkr: number;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  const safeCommission = Math.max(0, Math.round(Number(params.commissionPkr) || 0));
  const netPayPkr = Math.max(
    0,
    Math.round((params.run.baseSalaryPkr || 0) + safeCommission - (params.run.deductionsPkr || 0))
  );
  try {
    await setDoc(
      doc(db, 'payrollRuns', params.run.id),
      {
        commissionPkr: safeCommission,
        netPayPkr,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `payrollRuns/${params.run.id}`);
  }
  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'payroll_commission_updated',
    targetType: 'payrollRun',
    targetId: params.run.id,
    summary: `Updated ${params.run.month} payroll commission for ${params.run.employeeName} to PKR ${safeCommission.toLocaleString()} (Net: PKR ${netPayPkr.toLocaleString()}).`,
    before: { commissionPkr: params.run.commissionPkr, netPayPkr: params.run.netPayPkr },
    after: { commissionPkr: safeCommission, netPayPkr },
  });
}

// =============================================================================
// KYC Verification, CMS Versioning, Owner-Only Banking, Saved Cars & Test Cleanup
// =============================================================================

export function subscribeKycSubmissions(
  canView: boolean,
  onData: (items: KycSubmission[]) => void
): Unsubscribe {
  if (!canView) {
    onData([]);
    return () => {};
  }
  return onSnapshot(
    collection(db, 'kycDocuments'),
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<KycSubmission, 'id'>) }))
        .sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt));
      onData(list);
    },
    () => onData([])
  );
}

export async function submitCustomerKyc(input: {
  customerId: string;
  customerName: string;
  companyName: string;
  idDocumentUrl: string;
  idDocumentName: string;
  businessDocUrl?: string;
  businessDocName?: string;
  vatNumber?: string;
  companyRegNumber?: string;
}): Promise<void> {
  const id = `kyc-${input.customerId}`;
  const batch = writeBatch(db);
  batch.set(
    doc(db, 'kycDocuments', id),
    {
      customerId: input.customerId,
      customerName: input.customerName,
      companyName: input.companyName,
      idDocumentUrl: input.idDocumentUrl,
      idDocumentName: input.idDocumentName,
      businessDocUrl: input.businessDocUrl || '',
      businessDocName: input.businessDocName || '',
      vatNumber: (input.vatNumber || '').trim().slice(0, 40),
      companyRegNumber: (input.companyRegNumber || '').trim().slice(0, 40),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  batch.update(doc(db, 'users', input.customerId), {
    kycStatus: 'pending',
    ...(input.vatNumber ? { vatNumber: input.vatNumber.trim().slice(0, 40) } : {}),
    ...(input.companyRegNumber
      ? { companyRegNumber: input.companyRegNumber.trim().slice(0, 40) }
      : {}),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function reviewCustomerKyc(params: {
  kyc: KycSubmission;
  nextStatus: 'under_review' | 'approved' | 'rejected';
  note?: string;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'kycDocuments', params.kyc.id), {
    status: params.nextStatus,
    reviewedByName: params.actorName,
    reviewNote: (params.note || '').trim().slice(0, 400),
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'users', params.kyc.customerId), {
    kycStatus: params.nextStatus,
    kycNote: (params.note || '').trim().slice(0, 400),
    verified: params.nextStatus === 'approved',
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: `kyc_${params.nextStatus}`,
    targetType: 'kyc',
    targetId: params.kyc.id,
    summary: `Updated KYC for ${params.kyc.customerName} (${params.kyc.companyName}) to ${params.nextStatus}.`,
  });
}

export function subscribeCmsVersions(
  canView: boolean,
  onData: (versions: CmsVersionRecord[]) => void
): Unsubscribe {
  if (!canView) {
    onData([]);
    return () => {};
  }
  return onSnapshot(
    collection(db, 'cmsVersions'),
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<CmsVersionRecord, 'id'>) }))
        .sort((a, b) => (b.versionNumber || 0) - (a.versionNumber || 0));
      onData(list);
    },
    () => onData([])
  );
}

export async function saveCmsVersionAndOptionalPublish(params: {
  content: LandingPageContent;
  publish: boolean;
  summary: string;
  existingVersions: CmsVersionRecord[];
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  const nextVer =
    params.existingVersions.reduce((m, v) => Math.max(m, v.versionNumber || 0), 0) + 1;
  const verId = generateDocumentId('cmsv');
  const { updatedAt: _ignoredUpdatedAt, ...cleanContent } = params.content;
  const batch = writeBatch(db);
  batch.set(doc(db, 'cmsVersions', verId), {
    versionNumber: nextVer,
    status: params.publish ? 'published' : 'draft',
    savedByName: params.actorName,
    summary: params.summary.trim().slice(0, 200) || (params.publish ? 'Published update' : 'Saved draft'),
    content: cleanContent,
    createdAt: serverTimestamp(),
  });
  if (params.publish) {
    batch.set(
      doc(db, 'landingContent', 'public'),
      { ...cleanContent, updatedAt: serverTimestamp() },
      { merge: true }
    );
  }
  await batch.commit();
  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: params.publish ? 'cms_published' : 'cms_draft_saved',
    targetType: 'cms',
    targetId: verId,
    summary: `${params.publish ? 'Published' : 'Saved draft'} CMS v${nextVer}: ${params.summary}`,
  });
}

export function subscribeBankingSettings(
  isAuthenticated: boolean,
  onData: (docData: BankingSettingsDoc | null) => void
): Unsubscribe {
  if (!isAuthenticated) {
    onData(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'bankingSettings', 'primary'),
    (snap) => {
      onData(snap.exists() ? (snap.data() as BankingSettingsDoc) : null);
    },
    () => onData(null)
  );
}

export async function saveBankingSettingsOwnerOnly(params: {
  banking: Omit<BankingSettingsDoc, 'updatedByUid' | 'updatedByEmail' | 'updatedAt'>;
  previous?: BankingSettingsDoc | null;
  confirmPassword?: string;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  // Enforce fresh password/Google re-authentication before modifying corporate bank wire details
  await reauthenticateCurrentUser(params.confirmPassword);

  const user = auth.currentUser;
  if (!user) throw new Error('Authentication required.');

  const payload = {
    bankName: params.banking.bankName.trim().slice(0, 120),
    bankBranch: params.banking.bankBranch.trim().slice(0, 120),
    accountName: params.banking.accountName.trim().slice(0, 120),
    accountNumber: params.banking.accountNumber.trim().slice(0, 60),
    swiftCode: params.banking.swiftCode.trim().toUpperCase().slice(0, 24),
    iban: (params.banking.iban || '').trim().toUpperCase().slice(0, 48),
    sortCode: (params.banking.sortCode || '').trim().slice(0, 24),
    beneficiaryCurrency: (params.banking.beneficiaryCurrency || 'GBP').trim().toUpperCase().slice(0, 8),
    bankAddress: params.banking.bankAddress.trim().slice(0, 240),
    updatedByUid: user.uid,
    updatedByEmail: user.email || '',
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'bankingSettings', 'primary'), payload, { merge: true });
  batch.set(
    doc(db, 'companySettings', 'default'),
    {
      bankName: payload.bankName,
      bankBranch: payload.bankBranch,
      accountName: payload.accountName,
      accountNumber: payload.accountNumber,
      swiftCode: payload.swiftCode,
      iban: payload.iban,
      bankAddress: payload.bankAddress,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  await batch.commit();

  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'banking_details_updated',
    targetType: 'bankingSettings',
    targetId: 'primary',
    summary: `Owner updated corporate banking wire details (${payload.bankName} / ${payload.swiftCode}).`,
    before: params.previous
      ? { bankName: params.previous.bankName, accountNumber: params.previous.accountNumber, swiftCode: params.previous.swiftCode }
      : null,
    after: { bankName: payload.bankName, accountNumber: payload.accountNumber, swiftCode: payload.swiftCode },
  });
}

export async function toggleSavedVehicleForCustomer(
  uid: string,
  currentIds: string[],
  vehicleId: string
): Promise<string[]> {
  const exists = currentIds.includes(vehicleId);
  const next = exists
    ? currentIds.filter((id) => id !== vehicleId)
    : [...currentIds, vehicleId].slice(0, 100);
  await updateDoc(doc(db, 'users', uid), {
    savedVehicleIds: next,
    updatedAt: serverTimestamp(),
  });
  return next;
}

export async function updateExtendedCustomerProfile(
  uid: string,
  updates: {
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
  }
): Promise<void> {
  await updateDoc(doc(db, 'users', uid), {
    displayName: updates.displayName.trim().slice(0, 100),
    companyName: updates.companyName.trim().slice(0, 120),
    country: updates.country.trim().slice(0, 80),
    defaultPortId: updates.defaultPortId.trim().slice(0, 64),
    phone: updates.phone.trim().slice(0, 40),
    consigneeName: (updates.consigneeName || '').trim().slice(0, 120),
    consigneeAddress: updates.consigneeAddress.trim().slice(0, 240),
    notifyParty: (updates.notifyParty || '').trim().slice(0, 160),
    dhlAddress: (updates.dhlAddress || '').trim().slice(0, 240),
    vatNumber: (updates.vatNumber || '').trim().slice(0, 40),
    companyRegNumber: (updates.companyRegNumber || '').trim().slice(0, 40),
    updatedAt: serverTimestamp(),
  });
}

/**
 * Owner-only cleanup utility: archives obvious test records & placeholder staff
 * (dsfj, Gg, Dd, custumer 33, Hulllaaaabhiajaoao, Alitesting, Hhjhhh..., Kenji Takahashi)
 * without touching the owner's real account (techhub.wali@gmail.com).
 */
export async function cleanupTestRecordsOwnerOnly(
  actorRole: UserRole,
  actorName: string
): Promise<{ archivedUsers: number; archivedEmployees: number; archivedInquiries: number }> {
  const TEST_PATTERNS = [
    /^dsfj$/i,
    /^gg$/i,
    /^dd$/i,
    /custumer\s*33/i,
    /hulllaaaabhiajaoao/i,
    /alitesting/i,
    /hhjhhh/i,
    /kenji\s*takahashi/i,
    /daniel\s*kamau/i,
    /chanda\s*mulenga/i,
    /mayumi\s*sato/i,
  ];
  const isTestString = (s: string) => TEST_PATTERNS.some((re) => re.test((s || '').trim()));

  let archivedUsers = 0;
  let archivedEmployees = 0;
  let archivedInquiries = 0;

  const usersSnap = await getDocs(collection(db, 'users'));
  const batch = writeBatch(db);
  for (const d of usersSnap.docs) {
    const data = d.data() as Partial<UserProfile>;
    if ((data.email || '').toLowerCase() === 'techhub.wali@gmail.com') continue;
    if (
      isTestString(data.displayName || '') ||
      isTestString(data.companyName || '') ||
      isTestString(data.email || '') ||
      isTestString(String(data.role || ''))
    ) {
      batch.update(doc(db, 'users', d.id), {
        accountStatus: 'suspended',
        archived: true,
        updatedAt: serverTimestamp(),
      });
      archivedUsers++;
    }
  }

  const empSnap = await getDocs(collection(db, 'hrEmployees'));
  for (const d of empSnap.docs) {
    const data = d.data() as Partial<HrEmployee>;
    if (
      isTestString(data.fullName || '') ||
      isTestString(data.email || '') ||
      isTestString(data.jobTitle || '')
    ) {
      batch.update(doc(db, 'hrEmployees', d.id), {
        status: 'inactive',
        archived: true,
        updatedAt: serverTimestamp(),
      });
      archivedEmployees++;
    }
  }

  const inqSnap = await getDocs(collection(db, 'inquiries'));
  for (const d of inqSnap.docs) {
    const data = d.data() as Record<string, unknown>;
    if (
      isTestString(String(data.buyerName || '')) ||
      isTestString(String(data.buyerEmail || ''))
    ) {
      batch.update(doc(db, 'inquiries', d.id), {
        status: 'cancelled',
        archived: true,
        updatedAt: serverTimestamp(),
      });
      archivedInquiries++;
    }
  }

  await batch.commit();
  await recordDetailedAuditLog({
    actorRole,
    actorName,
    action: 'test_records_cleaned',
    targetType: 'system',
    targetId: 'cleanup',
    summary: `Archived test records: ${archivedUsers} user(s), ${archivedEmployees} HR record(s), ${archivedInquiries} inquiry(s).`,
  });

  return { archivedUsers, archivedEmployees, archivedInquiries };
}

export async function saveExtendedCompanyProfile(
  settings: CompanySettings,
  previous: CompanySettings,
  actorRole: UserRole,
  actorName: string
): Promise<void> {
  const { updatedAt: _ignoredUpdatedAt, ...cleanSettings } = settings;
  await setDoc(
    doc(db, 'companySettings', 'exportProfile'),
    {
      ...cleanSettings,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  await recordDetailedAuditLog({
    actorRole,
    actorName,
    action: 'company_settings_updated',
    targetType: 'companySettings',
    targetId: 'exportProfile',
    summary: `Updated company profile settings (${settings.companyName}).`,
    before: {
      companyName: previous.companyName,
      supportEmail: previous.supportEmail,
      invoicePrefix: previous.invoicePrefix,
    },
    after: {
      companyName: settings.companyName,
      supportEmail: settings.supportEmail,
      invoicePrefix: settings.invoicePrefix,
    },
  });
}

export async function exportFullOwnerBackupJson(
  actorRole: UserRole,
  actorName: string
): Promise<void> {
  const collectionNames = [
    'vehicles',
    'vehicleInternal',
    'users',
    'orders',
    'quotations',
    'sourcingRequests',
    'inquiries',
    'containers',
    'documents',
    'financeRecords',
    'hrEmployees',
    'hrLeaveRequests',
    'payrollRuns',
    'teamTasks',
    'companySettings',
    'auditLogs',
  ];

  const payload: Record<string, unknown> = {
    exportedAt: new Date().toISOString(),
    exportedBy: actorName,
    collections: {},
  };
  const cols: Record<string, unknown[]> = {};
  for (const name of collectionNames) {
    try {
      const snap = await getDocs(collection(db, name));
      cols[name] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch {
      cols[name] = [];
    }
  }
  payload.collections = cols;

  await recordDetailedAuditLog({
    actorRole,
    actorName,
    action: 'owner_backup_exported',
    targetType: 'backup',
    targetId: new Date().toISOString().slice(0, 10),
    summary: `Owner exported full JSON backup (${collectionNames.length} collections).`,
  });

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `auzio-traders-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// =============================================================================
// Sales Representative Workspace: Add Own Customer & Previous Work Portfolio
// =============================================================================

export async function createSalesRepCustomer(params: {
  displayName: string;
  companyName: string;
  email: string;
  phone: string;
  secondaryPhone?: string;
  country: string;
  city?: string;
  defaultPortId: string;
  preferredCurrency?: RepOrderCurrency;
  paymentTerms?: string;
  preferredCars?: string;
  consigneeName?: string;
  consigneeAddress?: string;
  notifyParty?: string;
  dhlAddress?: string;
  vatNumber?: string;
  companyRegNumber?: string;
  repNotes?: string;
  accountType: 'customer' | 'dealer';
  repUid: string;
  repName: string;
  repEmail: string;
  teamLeadUid?: string;
  actorRole: UserRole;
}): Promise<string> {
  const uid = generateDocumentId('cust');
  const path = `users/${uid}`;
  const cleanNotes = (params.repNotes || '').trim().slice(0, 1000);
  const cleanEmail = params.email.trim().toLowerCase().slice(0, 120);
  try {
    await setDoc(doc(db, 'users', uid), {
      uid,
      email: cleanEmail,
      displayName: params.displayName.trim().slice(0, 100),
      role: params.accountType,
      accountStatus: 'active',
      companyName: (params.companyName || params.displayName).trim().slice(0, 120),
      country: params.country.trim().slice(0, 80) || 'United Kingdom',
      city: (params.city || '').trim().slice(0, 80),
      defaultPortId: params.defaultPortId.trim().slice(0, 64) || 'southampton-uk',
      phone: params.phone.trim().slice(0, 40),
      secondaryPhone: (params.secondaryPhone || '').trim().slice(0, 40),
      preferredCurrency: params.preferredCurrency || 'JPY',
      paymentTerms: (params.paymentTerms || '').trim().slice(0, 140),
      preferredCars: (params.preferredCars || '').trim().slice(0, 240),
      consigneeName: (params.consigneeName || params.companyName || params.displayName).trim().slice(0, 120),
      consigneeAddress: (params.consigneeAddress || '').trim().slice(0, 300),
      notifyParty: (params.notifyParty || '').trim().slice(0, 180),
      dhlAddress: (params.dhlAddress || '').trim().slice(0, 300),
      vatNumber: (params.vatNumber || '').trim().slice(0, 60),
      companyRegNumber: (params.companyRegNumber || '').trim().slice(0, 60),
      repNotes: cleanNotes,
      kycNote: cleanNotes,
      assignedRepUid: params.repUid,
      assignedRepName: params.repName.trim().slice(0, 100),
      assignedRepEmail: params.repEmail.trim().toLowerCase().slice(0, 120),
      ...(params.teamLeadUid ? { teamLeadUid: params.teamLeadUid } : {}),
      kycStatus: 'approved',
      savedVehicleIds: [],
      verified: true,
      archived: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.repName,
      action: 'sales_customer_created',
      targetType: 'user',
      targetId: uid,
      summary: `${params.repName} added customer ${params.displayName} (${params.companyName || params.accountType}).`,
      after: {
        displayName: params.displayName,
        companyName: params.companyName,
        role: params.accountType,
        assignedRepUid: params.repUid,
      },
    });
    return uid;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateSalesRepCustomerProfile(params: {
  customer: UserProfile;
  updates: {
    displayName: string;
    companyName: string;
    accountType: 'customer' | 'dealer';
    phone: string;
    secondaryPhone?: string;
    email?: string;
    country: string;
    city?: string;
    defaultPortId: string;
    preferredCurrency?: RepOrderCurrency;
    paymentTerms?: string;
    preferredCars?: string;
    consigneeName?: string;
    consigneeAddress?: string;
    notifyParty?: string;
    dhlAddress?: string;
    vatNumber?: string;
    companyRegNumber?: string;
    repNotes?: string;
  };
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  const { customer, updates } = params;
  const path = `users/${customer.uid}`;
  const cleanNotes = (updates.repNotes || '').trim().slice(0, 1000);
  const cleanEmail = (updates.email || '').trim().toLowerCase().slice(0, 120);

  try {
    await updateDoc(doc(db, 'users', customer.uid), {
      displayName: updates.displayName.trim().slice(0, 100),
      companyName: (updates.companyName || updates.displayName).trim().slice(0, 120),
      role: updates.accountType === 'dealer' ? 'dealer' : 'customer',
      phone: updates.phone.trim().slice(0, 40),
      secondaryPhone: (updates.secondaryPhone || '').trim().slice(0, 40),
      ...(cleanEmail ? { email: cleanEmail } : {}),
      country: updates.country.trim().slice(0, 80) || 'United Kingdom',
      city: (updates.city || '').trim().slice(0, 80),
      defaultPortId: updates.defaultPortId.trim().slice(0, 64) || 'southampton-uk',
      preferredCurrency: updates.preferredCurrency || 'JPY',
      paymentTerms: (updates.paymentTerms || '').trim().slice(0, 140),
      preferredCars: (updates.preferredCars || '').trim().slice(0, 240),
      consigneeName: (updates.consigneeName || '').trim().slice(0, 120),
      consigneeAddress: (updates.consigneeAddress || '').trim().slice(0, 300),
      notifyParty: (updates.notifyParty || '').trim().slice(0, 180),
      dhlAddress: (updates.dhlAddress || '').trim().slice(0, 300),
      vatNumber: (updates.vatNumber || '').trim().slice(0, 60),
      companyRegNumber: (updates.companyRegNumber || '').trim().slice(0, 60),
      repNotes: cleanNotes,
      kycNote: cleanNotes,
      updatedAt: serverTimestamp(),
    });
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'sales_customer_updated',
      targetType: 'user',
      targetId: customer.uid,
      summary: `${params.actorName} updated profile details for customer ${updates.displayName.trim()}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateSalesRepCustomerNote(params: {
  customer: UserProfile;
  repNotes: string;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  const path = `users/${params.customer.uid}`;
  const cleanNotes = params.repNotes.trim().slice(0, 1000);
  try {
    await updateDoc(doc(db, 'users', params.customer.uid), {
      repNotes: cleanNotes,
      kycNote: cleanNotes,
      updatedAt: serverTimestamp(),
    });
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'sales_customer_note_updated',
      targetType: 'user',
      targetId: params.customer.uid,
      summary: `${params.actorName} updated notes for customer ${params.customer.displayName}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createSalesRepDailyLead(params: {
  dealerName: string;
  whatsappPhone: string;
  email?: string;
  country: string;
  destinationPortId: string;
  destinationPortName: string;
  carWanted: string;
  callStatus: 'called_no_answer' | 'interested' | 'send_stock_list' | 'quote_requested';
  nextFollowUpDate?: string;
  notes?: string;
  currency: CurrencyCode;
  repUid: string;
  repName: string;
  repEmail: string;
  teamLeadUid?: string;
  actorRole: UserRole;
}): Promise<{ id: string; trackingCode: string }> {
  const id = generateDocumentId('inq');
  const trackingCode = generateTrackingCode();
  const path = `inquiries/${id}`;
  const nowIso = new Date().toISOString();
  const cleanNote = (params.notes || '').trim().slice(0, 1000);
  const cleanFollowUpDate = (params.nextFollowUpDate || '').trim().slice(0, 24);
  const mappedStage: OrderMilestone =
    params.callStatus === 'quote_requested' ? 'proforma_issued' : 'received';

  try {
    await setDoc(doc(db, 'inquiries', id), {
      trackingCode,
      type: 'inquiry',
      vehicleId: '',
      vehicleStockCode: 'DAILY-LEAD',
      vehicleTitle: params.carWanted.trim().slice(0, 160) || 'General Car Inquiry',
      buyerName: params.dealerName.trim().slice(0, 120),
      buyerEmail: (params.email || '').trim().toLowerCase().slice(0, 120),
      buyerPhone: params.whatsappPhone.trim().slice(0, 48),
      buyerCountry: params.country.trim().slice(0, 80) || 'United Kingdom',
      destinationPortId: params.destinationPortId.trim().slice(0, 64) || 'southampton-uk',
      destinationPortName: params.destinationPortName.trim().slice(0, 100) || 'Southampton Port',
      shippingMethod: 'roro',
      includeInsurance: true,
      fobPriceUsd: 0,
      freightUsd: 0,
      inspectionUsd: 0,
      insuranceUsd: 0,
      quotedCifUsd: 0,
      currency: params.currency || 'GBP',
      message: cleanNote || `Daily call logged for ${params.carWanted.trim() || 'vehicle stock'}.`,
      status: mappedStage,
      callStatus: params.callStatus,
      vesselName: '',
      etaDate: '',
      adminNotes: cleanNote,
      ...(cleanFollowUpDate ? { nextFollowUpDate: cleanFollowUpDate } : {}),
      followUpHistory: [
        {
          note: cleanNote || `Call status: ${params.callStatus.replace(/_/g, ' ')}`,
          stage: mappedStage,
          ...(cleanFollowUpDate ? { nextFollowUpDate: cleanFollowUpDate } : {}),
          actorName: params.repName,
          actorUid: params.repUid,
          timestamp: nowIso,
        },
      ],
      assignedRepUid: params.repUid,
      assignedRepName: params.repName.trim().slice(0, 100),
      assignedRepEmail: params.repEmail.trim().toLowerCase().slice(0, 120),
      ...(params.teamLeadUid ? { teamLeadUid: params.teamLeadUid } : {}),
      archived: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.repName,
      action: 'sales_daily_lead_logged',
      targetType: 'inquiry',
      targetId: id,
      summary: `${params.repName} logged daily lead for ${params.dealerName} (${params.carWanted || 'General Inquiry'}).`,
      after: { trackingCode, buyerName: params.dealerName, callStatus: params.callStatus },
    });
    return { id, trackingCode };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateSalesRepLeadNote(params: {
  inquiry: Inquiry;
  callStatus:
    | 'called_no_answer'
    | 'interested'
    | 'send_stock_list'
    | 'quote_requested'
    | 'converted_customer';
  notes: string;
  nextFollowUpDate?: string;
  convertedCustomerId?: string;
  actorRole: UserRole;
  actorName: string;
  actorUid?: string;
}): Promise<void> {
  const path = `inquiries/${params.inquiry.id}`;
  const nowIso = new Date().toISOString();
  const cleanNote = params.notes.trim().slice(0, 1000);
  const cleanDate = (params.nextFollowUpDate || '').trim().slice(0, 24);
  const mappedStage: OrderMilestone =
    params.callStatus === 'quote_requested'
      ? 'proforma_issued'
      : params.callStatus === 'converted_customer'
        ? 'deposit_confirmed'
        : params.inquiry.status || 'received';

  const prevHistory = Array.isArray(params.inquiry.followUpHistory)
    ? params.inquiry.followUpHistory
    : [];

  const nextEntry = {
    note: cleanNote || `Call status updated to ${params.callStatus.replace(/_/g, ' ')}`,
    stage: mappedStage,
    ...(cleanDate ? { nextFollowUpDate: cleanDate } : {}),
    actorName: params.actorName,
    actorUid: params.actorUid || auth.currentUser?.uid || '',
    timestamp: nowIso,
  };

  try {
    await updateDoc(doc(db, 'inquiries', params.inquiry.id), {
      status: mappedStage,
      callStatus: params.callStatus,
      adminNotes: cleanNote,
      nextFollowUpDate: cleanDate,
      ...(params.convertedCustomerId ? { convertedCustomerId: params.convertedCustomerId } : {}),
      followUpHistory: [nextEntry, ...prevHistory].slice(0, 30),
      updatedAt: serverTimestamp(),
    });
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'sales_lead_updated',
      targetType: 'inquiry',
      targetId: params.inquiry.id,
      summary: `${params.actorName} updated lead ${params.inquiry.buyerName} to "${params.callStatus.replace(/_/g, ' ')}".`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createSalesRepQuoteRequest(params: {
  customerId: string;
  customerName: string;
  customerCompany: string;
  carSourceType: 'auction_car' | 'custom_car';
  vendorSource: 'AA Japan' | 'Apex Traders';
  make: string;
  model: string;
  yearMin?: number;
  yearMax?: number;
  maxBudgetUsd: number;
  maxBudgetJpy?: number;
  budgetCurrency: CurrencyCode;
  destinationCountry: string;
  destinationPortId: string;
  referenceLinks?: string;
  notes?: string;
  repUid: string;
  repName: string;
  teamLeadUid?: string;
  actorRole: UserRole;
}): Promise<{ id: string; requestCode: string }> {
  const id = generateDocumentId('sr');
  const requestCode = `QT-AUZ-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 8999)}`;
  const path = `sourcingRequests/${id}`;
  const yMin = Math.max(1985, Math.min(2027, Math.round(params.yearMin || 2018)));
  const yMax = Math.max(yMin, Math.min(2027, Math.round(params.yearMax || yMin)));
  const budgetUsd = Math.max(0, Math.min(2000000, Math.round(params.maxBudgetUsd || 0)));
  const exactBudgetJpy =
    typeof params.maxBudgetJpy === 'number' && Number.isFinite(params.maxBudgetJpy) && params.maxBudgetJpy > 0
      ? Math.max(0, Math.round(params.maxBudgetJpy))
      : undefined;
  const carTypeLabel = params.carSourceType === 'auction_car' ? 'Auction Car' : 'Custom Car';
  const combinedNotes = [
    `[Car Type: ${carTypeLabel} | Supplier: ${params.vendorSource}]`,
    (params.notes || '').trim(),
  ]
    .filter(Boolean)
    .join(' ')
    .slice(0, 1000);

  try {
    await setDoc(doc(db, 'sourcingRequests', id), {
      requestCode,
      customerId: params.customerId.trim().slice(0, 128) || params.repUid,
      customerName: params.customerName.trim().slice(0, 100),
      customerCompany: (params.customerCompany || params.customerName).trim().slice(0, 120),
      assignedStaffId: params.repUid,
      assignedStaffName: params.repName.trim().slice(0, 100),
      ...(params.teamLeadUid ? { teamLeadUid: params.teamLeadUid } : {}),
      make: params.make.trim().slice(0, 40) || 'Any Make',
      model: params.model.trim().slice(0, 60) || 'Any Model',
      yearMin: yMin,
      yearMax: yMax,
      mileageMaxKm: 120000,
      gradePref: '4+',
      engineCc: 'Any',
      transmission: 'Automatic',
      fuelType: 'Any',
      colorPref: 'Any',
      quantity: 1,
      maxBudgetUsd: budgetUsd,
      ...(exactBudgetJpy !== undefined ? { maxBudgetJpy: exactBudgetJpy } : {}),
      budgetCurrency: params.budgetCurrency || 'JPY',
      destinationCountry: params.destinationCountry.trim().slice(0, 80) || 'United Kingdom',
      destinationPortId: params.destinationPortId.trim().slice(0, 64) || 'southampton-uk',
      sourcingChannel: params.carSourceType === 'auction_car' ? 'auction' : 'either',
      carSourceType: params.carSourceType,
      vendorSource: params.vendorSource,
      referenceLinks: (params.referenceLinks || '').trim().slice(0, 500),
      notes: combinedNotes,
      maxBidAcknowledged: true,
      status: 'new',
      options: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.repName,
      action: 'sales_quote_request_created',
      targetType: 'sourcingRequest',
      targetId: id,
      summary: `${params.repName} requested price (${carTypeLabel} via ${params.vendorSource}) for ${params.customerName}: ${params.make} ${params.model}.`,
      after: {
        requestCode,
        carSourceType: params.carSourceType,
        vendorSource: params.vendorSource,
        maxBudgetUsd: budgetUsd,
      },
    });
    return { id, requestCode };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export function subscribeSalesPreviousWork(
  params: {
    enabled: boolean;
    repUid?: string | null;
    canViewAll?: boolean;
  },
  onData: (items: SalesPreviousWork[]) => void
): Unsubscribe {
  if (!params.enabled || (!params.canViewAll && !params.repUid)) {
    onData([]);
    return () => {};
  }
  const q = params.canViewAll
    ? collection(db, 'salesPreviousWork')
    : query(collection(db, 'salesPreviousWork'), where('repUid', '==', params.repUid));

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<SalesPreviousWork, 'id'>) }))
        .filter((item) => !item.archived)
        .sort((a, b) => {
          const cmp = (b.completedDate || '').localeCompare(a.completedDate || '');
          if (cmp !== 0) return cmp;
          return toMs(b.createdAt) - toMs(a.createdAt);
        });
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'salesPreviousWork');
      } catch {
        // Logged
      }
      onData([]);
    }
  );
}

export async function saveSalesPreviousWork(params: {
  input: Omit<SalesPreviousWork, 'id' | 'createdAt' | 'updatedAt'>;
  existingId?: string;
  actorRole: UserRole;
  actorName: string;
}): Promise<string> {
  const id = params.existingId || generateDocumentId('pw');
  const path = `salesPreviousWork/${id}`;
  const payload = {
    repUid: params.input.repUid.trim().slice(0, 128),
    repName: params.input.repName.trim().slice(0, 100),
    repEmail: params.input.repEmail.trim().toLowerCase().slice(0, 120),
    ...(params.input.teamLeadUid ? { teamLeadUid: params.input.teamLeadUid.slice(0, 128) } : {}),
    workType: params.input.workType,
    title: params.input.title.trim().slice(0, 160),
    customerName: params.input.customerName.trim().slice(0, 120),
    customerCompany: params.input.customerCompany.trim().slice(0, 120),
    vehicleSummary: params.input.vehicleSummary.trim().slice(0, 160),
    chassisCode: (params.input.chassisCode || '').trim().toUpperCase().slice(0, 48),
    destinationPort: params.input.destinationPort.trim().slice(0, 80),
    dealValueUsd: Math.max(0, Math.round(Number(params.input.dealValueUsd) || 0)),
    currency: (params.input.currency || 'GBP').trim().toUpperCase().slice(0, 8),
    completedDate: params.input.completedDate.trim().slice(0, 24),
    ...(params.input.proofUrl ? { proofUrl: params.input.proofUrl } : {}),
    ...(params.input.proofFileName ? { proofFileName: params.input.proofFileName.slice(0, 160) } : {}),
    notes: (params.input.notes || '').trim().slice(0, 1000),
    archived: false,
    updatedAt: serverTimestamp(),
  };

  try {
    if (params.existingId) {
      await setDoc(doc(db, 'salesPreviousWork', id), payload, { merge: true });
    } else {
      await setDoc(doc(db, 'salesPreviousWork', id), {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: params.existingId ? 'sales_previous_work_updated' : 'sales_previous_work_added',
      targetType: 'salesPreviousWork',
      targetId: id,
      summary: `${params.actorName} ${params.existingId ? 'updated' : 'logged'} previous work: "${payload.title}" (${payload.customerName}).`,
      after: { title: payload.title, customerName: payload.customerName, dealValueUsd: payload.dealValueUsd },
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, params.existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function archiveSalesPreviousWork(params: {
  record: SalesPreviousWork;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  const path = `salesPreviousWork/${params.record.id}`;
  try {
    await updateDoc(doc(db, 'salesPreviousWork', params.record.id), {
      archived: true,
      updatedAt: serverTimestamp(),
    });
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'sales_previous_work_archived',
      targetType: 'salesPreviousWork',
      targetId: params.record.id,
      summary: `${params.actorName} archived previous work entry "${params.record.title}".`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// =============================================================================
// CRM Leads, Customers & KYC — Create, Follow-Up, Assign, Edit & Super Admin Delete
// =============================================================================

export async function createManualLeadInquiry(params: {
  input: {
    type: 'inquiry' | 'reservation';
    buyerName: string;
    buyerEmail: string;
    buyerPhone: string;
    buyerCountry: string;
    destinationPortId: string;
    destinationPortName: string;
    vehicleId?: string;
    vehicleStockCode?: string;
    vehicleTitle: string;
    shippingMethod?: ShippingMethod;
    quotedCifUsd: number;
    currency: CurrencyCode;
    status: OrderMilestone;
    message?: string;
    adminNotes?: string;
    nextFollowUpDate?: string;
    assignedRepUid?: string;
    assignedRepName?: string;
    assignedRepEmail?: string;
  };
  actorRole: UserRole;
  actorName: string;
  actorUid?: string;
}): Promise<{ id: string; trackingCode: string }> {
  const id = generateDocumentId('inq');
  const trackingCode = generateTrackingCode();
  const path = `inquiries/${id}`;
  const nowIso = new Date().toISOString();
  const cleanNote = (params.input.adminNotes || '').trim().slice(0, 1000);
  const cleanFollowUpDate = (params.input.nextFollowUpDate || '').trim().slice(0, 24);
  const cif = Math.max(0, Math.round(Number(params.input.quotedCifUsd) || 0));

  const payload = {
    trackingCode,
    type: params.input.type,
    vehicleId: (params.input.vehicleId || '').trim().slice(0, 80),
    vehicleStockCode: (params.input.vehicleStockCode || 'MANUAL').trim().toUpperCase().slice(0, 40),
    vehicleTitle: params.input.vehicleTitle.trim().slice(0, 160),
    buyerName: params.input.buyerName.trim().slice(0, 120),
    buyerEmail: params.input.buyerEmail.trim().toLowerCase().slice(0, 120),
    buyerPhone: params.input.buyerPhone.trim().slice(0, 48),
    buyerCountry: params.input.buyerCountry.trim().slice(0, 80),
    destinationPortId: params.input.destinationPortId.trim().slice(0, 64),
    destinationPortName: params.input.destinationPortName.trim().slice(0, 100),
    shippingMethod: params.input.shippingMethod || 'roro',
    includeInsurance: true,
    fobPriceUsd: Math.round(cif * 0.85),
    freightUsd: Math.round(cif * 0.12),
    inspectionUsd: 285,
    insuranceUsd: Math.round(cif * 0.015),
    quotedCifUsd: cif,
    currency: params.input.currency || 'USD',
    message: (params.input.message || '').trim().slice(0, 1000),
    status: params.input.status || 'received',
    vesselName: '',
    etaDate: '',
    adminNotes: cleanNote,
    ...(cleanFollowUpDate ? { nextFollowUpDate: cleanFollowUpDate } : {}),
    followUpHistory: cleanNote
      ? [
          {
            note: cleanNote,
            stage: params.input.status || 'received',
            ...(cleanFollowUpDate ? { nextFollowUpDate: cleanFollowUpDate } : {}),
            actorName: params.actorName,
            actorUid: params.actorUid || auth.currentUser?.uid || '',
            timestamp: nowIso,
          },
        ]
      : [],
    assignedRepUid: (params.input.assignedRepUid || '').trim().slice(0, 128),
    assignedRepName: (params.input.assignedRepName || '').trim().slice(0, 100),
    assignedRepEmail: (params.input.assignedRepEmail || '').trim().toLowerCase().slice(0, 120),
    archived: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'inquiries', id), payload);
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'crm_lead_created',
      targetType: 'inquiry',
      targetId: id,
      summary: `${params.actorName} manually added lead ${trackingCode} for ${payload.buyerName} (${payload.vehicleTitle}).`,
      after: { trackingCode, buyerName: payload.buyerName, status: payload.status },
    });
    return { id, trackingCode };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateInquiryFollowUp(params: {
  inquiry: Inquiry;
  status: OrderMilestone;
  adminNotes: string;
  nextFollowUpDate?: string;
  actorRole: UserRole;
  actorName: string;
  actorUid?: string;
}): Promise<void> {
  const path = `inquiries/${params.inquiry.id}`;
  const nowIso = new Date().toISOString();
  const cleanNote = params.adminNotes.trim().slice(0, 1000);
  const cleanDate = (params.nextFollowUpDate || '').trim().slice(0, 24);
  const prevHistory = Array.isArray(params.inquiry.followUpHistory)
    ? params.inquiry.followUpHistory
    : [];

  const nextEntry = {
    note: cleanNote || `Stage updated to ${params.status.replace(/_/g, ' ')}`,
    stage: params.status,
    ...(cleanDate ? { nextFollowUpDate: cleanDate } : {}),
    actorName: params.actorName,
    actorUid: params.actorUid || auth.currentUser?.uid || '',
    timestamp: nowIso,
  };

  const nextHistory = [nextEntry, ...prevHistory].slice(0, 30);

  try {
    await updateDoc(doc(db, 'inquiries', params.inquiry.id), {
      status: params.status,
      adminNotes: cleanNote,
      nextFollowUpDate: cleanDate,
      followUpHistory: nextHistory,
      updatedAt: serverTimestamp(),
    });
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'crm_lead_followup_logged',
      targetType: 'inquiry',
      targetId: params.inquiry.id,
      summary: `${params.actorName} updated ${params.inquiry.trackingCode} (${params.inquiry.buyerName}) to "${params.status}".`,
      before: { status: params.inquiry.status },
      after: { status: params.status, nextFollowUpDate: cleanDate },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function assignInquirySalesRep(params: {
  inquiry: Inquiry;
  repUid: string;
  repName: string;
  repEmail: string;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  const path = `inquiries/${params.inquiry.id}`;
  try {
    await updateDoc(doc(db, 'inquiries', params.inquiry.id), {
      assignedRepUid: params.repUid.trim().slice(0, 128),
      assignedRepName: params.repName.trim().slice(0, 100),
      assignedRepEmail: params.repEmail.trim().toLowerCase().slice(0, 120),
      updatedAt: serverTimestamp(),
    });
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'crm_lead_rep_assigned',
      targetType: 'inquiry',
      targetId: params.inquiry.id,
      summary: `${params.actorName} assigned ${params.inquiry.trackingCode} to ${params.repName || 'Unassigned'}.`,
      after: { assignedRepName: params.repName },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateInquiryFullDetails(params: {
  inquiry: Inquiry;
  updates: {
    type: 'inquiry' | 'reservation';
    buyerName: string;
    buyerEmail: string;
    buyerPhone: string;
    buyerCountry: string;
    destinationPortId: string;
    destinationPortName: string;
    vehicleTitle: string;
    vehicleStockCode: string;
    quotedCifUsd: number;
    status: OrderMilestone;
    message: string;
    adminNotes: string;
    nextFollowUpDate: string;
    assignedRepUid: string;
    assignedRepName: string;
    assignedRepEmail: string;
  };
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  const path = `inquiries/${params.inquiry.id}`;
  const cif = Math.max(0, Math.round(Number(params.updates.quotedCifUsd) || 0));
  try {
    await updateDoc(doc(db, 'inquiries', params.inquiry.id), {
      type: params.updates.type,
      buyerName: params.updates.buyerName.trim().slice(0, 120),
      buyerEmail: params.updates.buyerEmail.trim().toLowerCase().slice(0, 120),
      buyerPhone: params.updates.buyerPhone.trim().slice(0, 48),
      buyerCountry: params.updates.buyerCountry.trim().slice(0, 80),
      destinationPortId: params.updates.destinationPortId.trim().slice(0, 64),
      destinationPortName: params.updates.destinationPortName.trim().slice(0, 100),
      vehicleTitle: params.updates.vehicleTitle.trim().slice(0, 160),
      vehicleStockCode: params.updates.vehicleStockCode.trim().toUpperCase().slice(0, 40),
      quotedCifUsd: cif,
      status: params.updates.status,
      message: params.updates.message.trim().slice(0, 1000),
      adminNotes: params.updates.adminNotes.trim().slice(0, 1000),
      nextFollowUpDate: params.updates.nextFollowUpDate.trim().slice(0, 24),
      assignedRepUid: params.updates.assignedRepUid.trim().slice(0, 128),
      assignedRepName: params.updates.assignedRepName.trim().slice(0, 100),
      assignedRepEmail: params.updates.assignedRepEmail.trim().toLowerCase().slice(0, 120),
      updatedAt: serverTimestamp(),
    });
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'crm_lead_edited_super_admin',
      targetType: 'inquiry',
      targetId: params.inquiry.id,
      summary: `${params.actorName} edited inquiry ${params.inquiry.trackingCode} (${params.updates.buyerName}).`,
      before: { buyerName: params.inquiry.buyerName, status: params.inquiry.status },
      after: { buyerName: params.updates.buyerName, status: params.updates.status },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function permanentlyDeleteInquiry(params: {
  inquiry: Inquiry;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  if (params.actorRole !== 'owner' && params.actorRole !== 'admin') {
    throw new Error('Only the Super Admin can permanently delete CRM leads and inquiries.');
  }
  const path = `inquiries/${params.inquiry.id}`;
  try {
    await deleteDoc(doc(db, 'inquiries', params.inquiry.id));
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'crm_lead_deleted_permanently',
      targetType: 'inquiry',
      targetId: params.inquiry.id,
      summary: `${params.actorName} permanently deleted inquiry ${params.inquiry.trackingCode} (${params.inquiry.buyerName}).`,
      before: { trackingCode: params.inquiry.trackingCode, buyerName: params.inquiry.buyerName },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function updateClientProfileFullDetails(params: {
  client: UserProfile;
  updates: {
    displayName: string;
    companyName: string;
    role: 'customer' | 'dealer';
    email: string;
    phone: string;
    country: string;
    defaultPortId: string;
    assignedRepUid: string;
    assignedRepName: string;
    assignedRepEmail: string;
    verified: boolean;
    openingBalanceJpy: number;
    jpyRate: number;
  };
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  if (params.actorRole !== 'owner' && params.actorRole !== 'admin') {
    throw new Error('Only the Super Admin can edit customer and dealer profiles.');
  }
  const path = `users/${params.client.uid}`;
  const openingJpy = Math.max(0, Math.round(Number(params.updates.openingBalanceJpy) || 0));
  const advanceUsd =
    params.updates.jpyRate > 0 ? Math.round(openingJpy / params.updates.jpyRate) : 0;

  try {
    await updateDoc(doc(db, 'users', params.client.uid), {
      displayName: params.updates.displayName.trim().slice(0, 120),
      companyName: params.updates.companyName.trim().slice(0, 140),
      role: params.updates.role,
      email: params.updates.email.trim().toLowerCase().slice(0, 120),
      phone: params.updates.phone.trim().slice(0, 48),
      country: params.updates.country.trim().slice(0, 80),
      defaultPortId: params.updates.defaultPortId.trim().slice(0, 64),
      assignedRepUid: params.updates.assignedRepUid.trim().slice(0, 128),
      assignedRepName: params.updates.assignedRepName.trim().slice(0, 100),
      assignedRepEmail: params.updates.assignedRepEmail.trim().toLowerCase().slice(0, 120),
      verified: params.updates.verified,
      kycStatus: params.updates.verified ? 'approved' : 'pending',
      openingBalanceJpy: openingJpy,
      advanceCreditUsd: advanceUsd,
      updatedAt: serverTimestamp(),
    });
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'crm_client_edited_super_admin',
      targetType: 'user',
      targetId: params.client.uid,
      summary: `${params.actorName} updated client profile "${params.updates.companyName || params.updates.displayName}".`,
      after: {
        displayName: params.updates.displayName,
        role: params.updates.role,
        verified: params.updates.verified,
      },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function permanentlyDeleteClientProfile(params: {
  client: UserProfile;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  if (params.actorRole !== 'owner' && params.actorRole !== 'admin') {
    throw new Error('Only the Super Admin can permanently delete customer or dealer accounts.');
  }
  if (auth.currentUser && auth.currentUser.uid === params.client.uid) {
    throw new Error('You cannot delete your own active Super Admin account.');
  }
  const path = `users/${params.client.uid}`;
  try {
    await deleteDoc(doc(db, 'users', params.client.uid));
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'crm_client_deleted_permanently',
      targetType: 'user',
      targetId: params.client.uid,
      summary: `${params.actorName} permanently deleted client "${params.client.companyName || params.client.displayName}" (${params.client.email}).`,
      before: { displayName: params.client.displayName, email: params.client.email },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function updateKycSubmissionDetails(params: {
  kyc: KycSubmission;
  updates: {
    customerName: string;
    companyName: string;
    docCategory: string;
    status: 'pending' | 'under_review' | 'approved' | 'rejected';
    reviewNote: string;
  };
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  if (params.actorRole !== 'owner' && params.actorRole !== 'admin') {
    throw new Error('Only the Super Admin can edit KYC verification records.');
  }
  const path = `kycDocuments/${params.kyc.id}`;
  try {
    await updateDoc(doc(db, 'kycDocuments', params.kyc.id), {
      customerName: params.updates.customerName.trim().slice(0, 120),
      companyName: params.updates.companyName.trim().slice(0, 140),
      docCategory: params.updates.docCategory.trim().slice(0, 80),
      status: params.updates.status,
      reviewNote: params.updates.reviewNote.trim().slice(0, 500),
      reviewerNote: params.updates.reviewNote.trim().slice(0, 500),
      reviewedByName: params.actorName,
      updatedAt: serverTimestamp(),
    });
    if (params.kyc.customerId) {
      await setDoc(
        doc(db, 'users', params.kyc.customerId),
        {
          verified: params.updates.status === 'approved',
          kycStatus: params.updates.status,
          kycNote: params.updates.reviewNote.trim().slice(0, 500),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'crm_kyc_edited_super_admin',
      targetType: 'kycDocument',
      targetId: params.kyc.id,
      summary: `${params.actorName} updated KYC record for ${params.updates.customerName} (${params.updates.status}).`,
      after: { status: params.updates.status },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function permanentlyDeleteKycSubmission(params: {
  kyc: KycSubmission;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  if (params.actorRole !== 'owner' && params.actorRole !== 'admin') {
    throw new Error('Only the Super Admin can permanently delete KYC submissions.');
  }
  const path = `kycDocuments/${params.kyc.id}`;
  try {
    await deleteDoc(doc(db, 'kycDocuments', params.kyc.id));
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'crm_kyc_deleted_permanently',
      targetType: 'kycDocument',
      targetId: params.kyc.id,
      summary: `${params.actorName} permanently deleted KYC submission for ${params.kyc.customerName}.`,
      before: { customerName: params.kyc.customerName, status: params.kyc.status },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// =============================================================================
// Global Super Admin Edit & Permanent Delete Operations (All Modules)
// =============================================================================

export async function permanentlyDeleteVehicle(params: {
  vehicle: Vehicle;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  if (!isSuperAdminRole(params.actorRole)) {
    throw new Error('Only the Super Admin can permanently delete inventory vehicles.');
  }
  const path = `vehicles/${params.vehicle.id}`;
  try {
    await deleteDoc(doc(db, 'vehicles', params.vehicle.id));
    try {
      await deleteDoc(doc(db, 'vehicleInternal', params.vehicle.id));
    } catch {
      // Optional internal cost document may not exist
    }
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'inventory_vehicle_deleted_permanently',
      targetType: 'vehicle',
      targetId: params.vehicle.id,
      summary: `${params.actorName} permanently deleted vehicle ${params.vehicle.stockCode} (${params.vehicle.year} ${params.vehicle.make} ${params.vehicle.model}).`,
      before: { stockCode: params.vehicle.stockCode, chassisCode: params.vehicle.chassisCode },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function updateSourcingRequestDetails(params: {
  request: SourcingRequest;
  updates: {
    customerName: string;
    customerCompany: string;
    make: string;
    model: string;
    yearMin: number;
    yearMax: number;
    mileageMaxKm: number;
    gradePref: string;
    maxBudgetUsd: number;
    destinationCountry: string;
    destinationPortId: string;
    status: SourcingRequest['status'];
    notes: string;
  };
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  if (!isSuperAdminRole(params.actorRole)) {
    throw new Error('Only the Super Admin can edit auction sourcing requests.');
  }
  const path = `sourcingRequests/${params.request.id}`;
  try {
    await updateDoc(doc(db, 'sourcingRequests', params.request.id), {
      customerName: params.updates.customerName.trim().slice(0, 120),
      customerCompany: params.updates.customerCompany.trim().slice(0, 140),
      make: params.updates.make.trim().slice(0, 60),
      model: params.updates.model.trim().slice(0, 80),
      yearMin: Number(params.updates.yearMin) || params.request.yearMin,
      yearMax: Number(params.updates.yearMax) || params.request.yearMax,
      mileageMaxKm: Math.max(0, Number(params.updates.mileageMaxKm) || 0),
      gradePref: params.updates.gradePref.trim().slice(0, 40),
      maxBudgetUsd: Math.max(0, Number(params.updates.maxBudgetUsd) || 0),
      destinationCountry: params.updates.destinationCountry.trim().slice(0, 80),
      destinationPortId: params.updates.destinationPortId.trim().slice(0, 60),
      status: params.updates.status,
      notes: params.updates.notes.trim().slice(0, 1000),
      updatedAt: serverTimestamp(),
    });
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'sourcing_request_edited_super_admin',
      targetType: 'sourcingRequest',
      targetId: params.request.id,
      summary: `${params.actorName} updated sourcing request ${params.request.requestCode} (${params.updates.make} ${params.updates.model}).`,
      after: { status: params.updates.status, maxBudgetUsd: params.updates.maxBudgetUsd },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function permanentlyDeleteSourcingRequest(params: {
  request: SourcingRequest;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  if (!isSuperAdminRole(params.actorRole)) {
    throw new Error('Only the Super Admin can permanently delete auction sourcing requests.');
  }
  const path = `sourcingRequests/${params.request.id}`;
  try {
    await deleteDoc(doc(db, 'sourcingRequests', params.request.id));
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'sourcing_request_deleted_permanently',
      targetType: 'sourcingRequest',
      targetId: params.request.id,
      summary: `${params.actorName} permanently deleted sourcing request ${params.request.requestCode} (${params.request.make} ${params.request.model}).`,
      before: { requestCode: params.request.requestCode, customerName: params.request.customerName },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function updateQuotationDetails(params: {
  quotation: Quotation;
  updates: {
    customerName: string;
    customerCompany: string;
    vehicleTitle: string;
    destinationPortName: string;
    fobVehicleUsd: number;
    auctionFeeUsd: number;
    exportDocsUsd: number;
    jevicInspectionUsd: number;
    seaFreightUsd: number;
    marineInsuranceUsd: number;
    status: Quotation['status'];
    validUntil: string;
    notes: string;
  };
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  if (!isSuperAdminRole(params.actorRole)) {
    throw new Error('Only the Super Admin can edit quotations.');
  }
  const fob = Math.max(0, Number(params.updates.fobVehicleUsd) || 0);
  const auction = Math.max(0, Number(params.updates.auctionFeeUsd) || 0);
  const docs = Math.max(0, Number(params.updates.exportDocsUsd) || 0);
  const insp = Math.max(0, Number(params.updates.jevicInspectionUsd) || 0);
  const freight = Math.max(0, Number(params.updates.seaFreightUsd) || 0);
  const ins = Math.max(0, Number(params.updates.marineInsuranceUsd) || 0);
  const totalCifUsd = Math.round(fob + auction + docs + insp + freight + ins);
  const path = `quotations/${params.quotation.id}`;
  try {
    await updateDoc(doc(db, 'quotations', params.quotation.id), {
      customerName: params.updates.customerName.trim().slice(0, 120),
      customerCompany: params.updates.customerCompany.trim().slice(0, 140),
      vehicleTitle: params.updates.vehicleTitle.trim().slice(0, 180),
      destinationPortName: params.updates.destinationPortName.trim().slice(0, 120),
      fobVehicleUsd: fob,
      auctionFeeUsd: auction,
      exportDocsUsd: docs,
      jevicInspectionUsd: insp,
      seaFreightUsd: freight,
      marineInsuranceUsd: ins,
      totalCifUsd,
      status: params.updates.status,
      validUntil: params.updates.validUntil.trim().slice(0, 32),
      notes: params.updates.notes.trim().slice(0, 1000),
      updatedAt: serverTimestamp(),
    });
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'quotation_edited_super_admin',
      targetType: 'quotation',
      targetId: params.quotation.id,
      summary: `${params.actorName} updated quotation ${params.quotation.quoteNumber} ($${totalCifUsd.toLocaleString()}).`,
      after: { status: params.updates.status, totalCifUsd },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function permanentlyDeleteQuotation(params: {
  quotation: Quotation;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  if (!isSuperAdminRole(params.actorRole)) {
    throw new Error('Only the Super Admin can permanently delete quotations.');
  }
  const path = `quotations/${params.quotation.id}`;
  try {
    await deleteDoc(doc(db, 'quotations', params.quotation.id));
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'quotation_deleted_permanently',
      targetType: 'quotation',
      targetId: params.quotation.id,
      summary: `${params.actorName} permanently deleted quotation ${params.quotation.quoteNumber} (${params.quotation.customerName}).`,
      before: { quoteNumber: params.quotation.quoteNumber, totalCifUsd: params.quotation.totalCifUsd },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function permanentlyDeleteSalesTarget(params: {
  targetId: string;
  staffName: string;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  if (!isSuperAdminRole(params.actorRole)) {
    throw new Error('Only the Super Admin can delete sales targets.');
  }
  const path = `salesTargets/${params.targetId}`;
  try {
    await deleteDoc(doc(db, 'salesTargets', params.targetId));
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'sales_target_deleted_permanently',
      targetType: 'salesTarget',
      targetId: params.targetId,
      summary: `${params.actorName} permanently deleted sales target for ${params.staffName}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function permanentlyDeleteContainerShipment(params: {
  container: ContainerShipment;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  if (!isSuperAdminRole(params.actorRole)) {
    throw new Error('Only the Super Admin can permanently delete container shipments.');
  }
  const path = `containers/${params.container.id}`;
  try {
    await deleteDoc(doc(db, 'containers', params.container.id));
    if (params.container.orderIds?.length) {
      await Promise.all(
        params.container.orderIds.map((orderId) =>
          updateDoc(doc(db, 'orders', orderId), {
            containerId: '',
            containerNumber: '',
            updatedAt: serverTimestamp(),
          }).catch(() => undefined)
        )
      );
    }
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'container_deleted_permanently',
      targetType: 'container',
      targetId: params.container.id,
      summary: `${params.actorName} permanently deleted shipment ${params.container.containerNumber} (${params.container.vesselName}).`,
      before: { containerNumber: params.container.containerNumber, stage: params.container.stage },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function updateVaultDocumentMetadata(params: {
  docRecord: ExportDocument;
  updates: {
    title: string;
    docType: ExportDocType;
    linkType: DocumentLinkType;
    orderId: string;
    orderNumber: string;
    containerId: string;
    containerNumber: string;
    customerId: string;
    clientName: string;
    chassisCode: string;
    isCustomerVisible: boolean;
    notes: string;
  };
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  if (!isSuperAdminRole(params.actorRole)) {
    throw new Error('Only the Super Admin can edit vault document details.');
  }
  const path = `documents/${params.docRecord.id}`;
  try {
    await updateDoc(doc(db, 'documents', params.docRecord.id), {
      title: params.updates.title.trim().slice(0, 160),
      docType: params.updates.docType,
      linkType: params.updates.linkType,
      orderId: params.updates.orderId.trim().slice(0, 100),
      orderNumber: params.updates.orderNumber.trim().slice(0, 60),
      containerId: params.updates.containerId.trim().slice(0, 100),
      containerNumber: params.updates.containerNumber.trim().slice(0, 60),
      customerId: params.updates.customerId.trim().slice(0, 128),
      clientName: params.updates.clientName.trim().slice(0, 120),
      chassisCode: params.updates.chassisCode.trim().slice(0, 60),
      isCustomerVisible: params.updates.isCustomerVisible,
      notes: params.updates.notes.trim().slice(0, 800),
      updatedAt: serverTimestamp(),
    });
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'document_edited_super_admin',
      targetType: 'document',
      targetId: params.docRecord.id,
      summary: `${params.actorName} updated document "${params.updates.title}" (${params.updates.docType}).`,
      after: { title: params.updates.title, isCustomerVisible: params.updates.isCustomerVisible },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateFinanceRecordDetails(params: {
  record: FinanceRecord;
  updates: {
    type: FinanceRecordType;
    referenceCode: string;
    counterpartyName: string;
    category: string;
    amountUsd: number;
    currency: CurrencyCode;
    status: FinanceRecordStatus;
    transactionDate: string;
    dueDate?: string;
    notes: string;
  };
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  if (!isSuperAdminRole(params.actorRole)) {
    throw new Error('Only the Super Admin can edit financial ledger entries.');
  }
  const path = `financeRecords/${params.record.id}`;
  try {
    const cleanAmount = Math.max(0, Number(params.updates.amountUsd) || 0);
    await updateDoc(doc(db, 'financeRecords', params.record.id), {
      type: params.updates.type,
      referenceCode: params.updates.referenceCode.trim().slice(0, 60),
      counterpartyName: params.updates.counterpartyName.trim().slice(0, 120),
      category: params.updates.category.trim().slice(0, 80),
      amountUsd: cleanAmount,
      currency: params.updates.currency,
      status: params.updates.status,
      reconciled: params.updates.status === 'reconciled' || params.updates.status === 'paid',
      transactionDate: params.updates.transactionDate.trim().slice(0, 32),
      dueDate: (params.updates.dueDate || '').trim().slice(0, 32),
      notes: params.updates.notes.trim().slice(0, 800),
      updatedAt: serverTimestamp(),
    });
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'finance_record_edited_super_admin',
      targetType: 'financeRecord',
      targetId: params.record.id,
      summary: `${params.actorName} updated ${params.updates.type} ${params.updates.referenceCode} ($${cleanAmount.toLocaleString()}).`,
      after: { amountUsd: cleanAmount, status: params.updates.status },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function permanentlyDeleteFinanceRecord(params: {
  record: FinanceRecord;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  if (!isSuperAdminRole(params.actorRole)) {
    throw new Error('Only the Super Admin can permanently delete finance ledger records.');
  }
  const path = `financeRecords/${params.record.id}`;
  try {
    await deleteDoc(doc(db, 'financeRecords', params.record.id));
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'finance_record_deleted_permanently',
      targetType: 'financeRecord',
      targetId: params.record.id,
      summary: `${params.actorName} permanently deleted ${params.record.type} ${params.record.referenceCode} ($${params.record.amountUsd.toLocaleString()}).`,
      before: { referenceCode: params.record.referenceCode, amountUsd: params.record.amountUsd },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function updateTeamTaskDetails(params: {
  task: TeamTask;
  updates: {
    title: string;
    description: string;
    department: string;
    assignedToUid?: string;
    assignedToName: string;
    priority: TeamTask['priority'];
    status: TeamTask['status'];
    dueDate: string;
    linkedCode?: string;
  };
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  if (!isSuperAdminRole(params.actorRole)) {
    throw new Error('Only the Super Admin can edit task details.');
  }
  const path = `teamTasks/${params.task.id}`;
  try {
    await updateDoc(doc(db, 'teamTasks', params.task.id), {
      title: params.updates.title.trim().slice(0, 160),
      description: params.updates.description.trim().slice(0, 1000),
      department: params.updates.department.trim().slice(0, 60),
      assignedToUid: (params.updates.assignedToUid || '').trim().slice(0, 128),
      assignedToName: params.updates.assignedToName.trim().slice(0, 100),
      priority: params.updates.priority,
      status: params.updates.status,
      dueDate: params.updates.dueDate.trim().slice(0, 32),
      linkedCode: (params.updates.linkedCode || '').trim().slice(0, 60),
      updatedAt: serverTimestamp(),
    });
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'team_task_edited_super_admin',
      targetType: 'teamTask',
      targetId: params.task.id,
      summary: `${params.actorName} updated task "${params.updates.title}" (${params.updates.status}).`,
      after: { status: params.updates.status, priority: params.updates.priority },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function permanentlyDeleteTeamTask(params: {
  task: TeamTask;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  if (!isSuperAdminRole(params.actorRole)) {
    throw new Error('Only the Super Admin can permanently delete tasks.');
  }
  const path = `teamTasks/${params.task.id}`;
  try {
    await deleteDoc(doc(db, 'teamTasks', params.task.id));
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'team_task_deleted_permanently',
      targetType: 'teamTask',
      targetId: params.task.id,
      summary: `${params.actorName} permanently deleted task "${params.task.title}".`,
      before: { title: params.task.title, status: params.task.status },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function permanentlyDeleteTestimonial(params: {
  id: string;
  authorName: string;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  if (!isSuperAdminRole(params.actorRole)) {
    throw new Error('Only the Super Admin can permanently delete testimonials.');
  }
  const path = `testimonials/${params.id}`;
  try {
    await deleteDoc(doc(db, 'testimonials', params.id));
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'cms_testimonial_deleted_permanently',
      targetType: 'testimonial',
      targetId: params.id,
      summary: `${params.actorName} permanently deleted testimonial from ${params.authorName}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function permanentlyDeleteSalesPreviousWork(params: {
  record: SalesPreviousWork;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  if (!isSuperAdminRole(params.actorRole)) {
    throw new Error('Only the Super Admin can permanently delete sales work records.');
  }
  const path = `salesPreviousWork/${params.record.id}`;
  try {
    await deleteDoc(doc(db, 'salesPreviousWork', params.record.id));
    await recordDetailedAuditLog({
      actorRole: params.actorRole,
      actorName: params.actorName,
      action: 'sales_previous_work_deleted_permanently',
      targetType: 'salesPreviousWork',
      targetId: params.record.id,
      summary: `${params.actorName} permanently deleted previous sale "${params.record.title}" (${params.record.customerName}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// =============================================================================
// Sales Representative Orders Tracker (Multi-Currency, Chassis Uniqueness,
// Payments, Papers Vault Sync, and Bulk Excel Import)
// =============================================================================

export const REP_ORDER_CURRENCIES: RepOrderCurrency[] = ['GBP', 'USD', 'EUR', 'JPY', 'PKR'];

export const REP_CURRENCY_SYMBOLS: Record<RepOrderCurrency, string> = {
  GBP: '£',
  USD: '$',
  EUR: '€',
  JPY: '¥',
  PKR: 'Rs ',
};

export const DEFAULT_REP_FX_FROM_USD: Record<RepOrderCurrency, number> = {
  USD: 1,
  GBP: 0.79,
  EUR: 0.92,
  JPY: 154,
  PKR: 278,
};

export const REP_STATUS_ORDER: RepOrderStatus[] = [
  'booked',
  'purchased',
  'shipped',
  'arrived',
  'delivered',
];

export function normalizeRepCurrency(raw?: string): RepOrderCurrency {
  const upper = (raw || 'GBP').trim().toUpperCase();
  if (upper === 'GBP' || upper === '£' || upper === 'POUND' || upper === 'POUNDS') return 'GBP';
  if (upper === 'USD' || upper === '$' || upper === 'US$' || upper === 'DOLLAR') return 'USD';
  if (upper === 'EUR' || upper === '€' || upper === 'EURO') return 'EUR';
  if (upper === 'JPY' || upper === '¥' || upper === 'YEN') return 'JPY';
  if (upper === 'PKR' || upper === 'RS' || upper === 'RS.' || upper === 'RUPEE') return 'PKR';
  return 'GBP';
}

export function getRepFxRateFromUsd(
  curr: RepOrderCurrency,
  fxRates?: Record<string, number>
): number {
  const live = fxRates?.[curr];
  if (typeof live === 'number' && Number.isFinite(live) && live > 0) {
    return live;
  }
  return DEFAULT_REP_FX_FROM_USD[curr] || 1;
}

function roundExactMoney(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100) / 100;
}

export function formatRepMoney(amount: number, curr: RepOrderCurrency): string {
  const sym = REP_CURRENCY_SYMBOLS[curr] || '¥';
  if (curr === 'JPY') {
    const safeInt = Number.isFinite(amount) ? Math.round(amount) : 0;
    const sign = safeInt < 0 ? '-' : '';
    return `${sign}${sym}${Math.abs(safeInt).toLocaleString('en-US')}`;
  }
  const safe = roundExactMoney(amount);
  const sign = safe < 0 ? '-' : '';
  const absVal = Math.abs(safe);
  const hasDecimals = Math.abs(absVal - Math.round(absVal)) >= 0.005;
  const formatted = absVal.toLocaleString('en-US', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  });
  return `${sign}${sym}${formatted}`;
}

export function convertRepMoney(
  amount: number,
  fromCurr: RepOrderCurrency,
  toCurr: RepOrderCurrency,
  fxRates?: Record<string, number>
): number {
  if (!Number.isFinite(amount) || amount === 0) return 0;
  if (fromCurr === toCurr) return amount;
  const fromRate = getRepFxRateFromUsd(fromCurr, fxRates);
  const toRate = getRepFxRateFromUsd(toCurr, fxRates);
  const usd = amount / fromRate;
  return usd * toRate;
}

export function normalizeChassisKey(raw?: string): string {
  return (raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
}

export function mapRepStatusToMilestone(status: RepOrderStatus): TradeOrderMilestone {
  switch (status) {
    case 'booked':
      return 'customer_approved';
    case 'purchased':
      return 'vehicle_purchased';
    case 'shipped':
      return 'shipped';
    case 'arrived':
      return 'arrived_port';
    case 'delivered':
      return 'completed';
  }
}

export function deriveRepStatusFromOrder(order: ExportOrder): RepOrderStatus {
  if (order.repStatus && REP_STATUS_ORDER.includes(order.repStatus)) {
    return order.repStatus;
  }
  switch (order.milestone) {
    case 'completed':
      return 'delivered';
    case 'arrived_port':
      return 'arrived';
    case 'shipped':
      return 'shipped';
    case 'vehicle_purchased':
    case 'payment_pending':
    case 'payment_received':
    case 'vehicle_in_yard':
    case 'export_docs_ready':
    case 'shipment_booked':
      return 'purchased';
    default:
      return 'booked';
  }
}

export function getOrderNativePricing(
  order: ExportOrder,
  fxRates?: Record<string, number>
): {
  currency: RepOrderCurrency;
  cnf: number;
  paid: number;
  balance: number;
} {
  const curr = normalizeRepCurrency(order.orderCurrency || order.currency || 'JPY');
  const rate =
    order.lockedExchangeRate && order.lockedExchangeRate > 0 && order.lockedCurrency === curr
      ? order.lockedExchangeRate
      : getRepFxRateFromUsd(curr, fxRates);

  const roundForCurr = (val: number) =>
    curr === 'JPY' ? Math.round(val) : roundExactMoney(val);

  const cnf =
    typeof order.cnfPriceNative === 'number' && Number.isFinite(order.cnfPriceNative)
      ? Math.max(0, roundForCurr(order.cnfPriceNative))
      : Math.max(0, roundForCurr((order.totalCifUsd || 0) * rate));

  const paidFromList = Array.isArray(order.repPayments)
    ? roundForCurr(order.repPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0))
    : null;

  const hasExplicitPaidNative =
    typeof order.paidAmountNative === 'number' && Number.isFinite(order.paidAmountNative);

  const paid =
    order.financialEditedAt && hasExplicitPaidNative
      ? Math.max(0, roundForCurr(order.paidAmountNative as number))
      : paidFromList !== null && paidFromList > 0
        ? Math.max(0, paidFromList)
        : hasExplicitPaidNative
          ? Math.max(0, roundForCurr(order.paidAmountNative as number))
          : Math.max(0, roundForCurr((order.paidUsd || 0) * rate));

  const balance = Math.max(0, roundForCurr(cnf - paid));
  return { currency: curr, cnf, paid, balance };
}

/**
 * Returns an order's C&F, Paid, and Balance figures standardized in JPY (¥).
 * If the order is already stored in JPY, returns exact stored Yen amounts;
 * legacy orders saved in GBP/USD/EUR/PKR are converted cleanly via live fxRates.
 */
export function getOrderJpyPricing(
  order: ExportOrder,
  fxRates?: Record<string, number>
): {
  currency: 'JPY';
  cnf: number;
  paid: number;
  balance: number;
} {
  const native = getOrderNativePricing(order, fxRates);
  if (native.currency === 'JPY') {
    return {
      currency: 'JPY',
      cnf: native.cnf,
      paid: native.paid,
      balance: native.balance,
    };
  }
  const cnfJpy = Math.max(0, Math.round(convertRepMoney(native.cnf, native.currency, 'JPY', fxRates)));
  const paidJpy = Math.max(0, Math.round(convertRepMoney(native.paid, native.currency, 'JPY', fxRates)));
  const balanceJpy = Math.max(0, Math.round(cnfJpy - paidJpy));
  return {
    currency: 'JPY',
    cnf: cnfJpy,
    paid: paidJpy,
    balance: balanceJpy,
  };
}

export async function checkGlobalChassisExists(
  chassis: string,
  localOrders: ExportOrder[],
  excludeOrderId?: string
): Promise<{ exists: boolean; existingOrderNumber?: string }> {
  const key = normalizeChassisKey(chassis);
  if (!key) return { exists: false };

  const localMatch = localOrders.find(
    (o) =>
      !o.archived &&
      o.id !== excludeOrderId &&
      normalizeChassisKey(o.chassisCode) === key
  );
  if (localMatch) {
    return { exists: true, existingOrderNumber: localMatch.orderNumber };
  }

  try {
    const snap = await getDoc(doc(db, 'chassisIndex', key));
    if (snap.exists()) {
      const data = snap.data() as { orderId?: string; orderNumber?: string };
      if (!excludeOrderId || data.orderId !== excludeOrderId) {
        return { exists: true, existingOrderNumber: data.orderNumber || 'an existing order' };
      }
    }
  } catch {
    // Fallback gracefully to local match check if offline or unindexed
  }
  return { exists: false };
}

export interface CreateSalesRepOrderInput {
  existingOrders: ExportOrder[];
  customerId: string;
  customerName: string;
  customerCompany: string;
  buyerType: 'dealer' | 'customer';
  orderCurrency: RepOrderCurrency;
  make: string;
  model: string;
  year: number;
  colour: string;
  mileageKm: number;
  chassisCode: string;
  supplierName: string;
  auctionAndLot: string;
  cnfPriceNative: number;
  initialPaidNative?: number;
  paymentDueDate: string;
  loadingPort: string;
  destinationPortId: string;
  destinationPortName: string;
  destinationCountry: string;
  repStatus: RepOrderStatus;
  vesselName?: string;
  blNumber?: string;
  etdDate?: string;
  etaDate?: string;
  repNotes?: string;
  fxRates?: Record<string, number>;
  repUid: string;
  repName: string;
  teamLeadUid?: string;
  actorRole: UserRole;
}

export async function createSalesRepOrder(
  input: CreateSalesRepOrderInput
): Promise<{ orderId: string; orderNumber: string }> {
  const cleanChassis = input.chassisCode.trim().toUpperCase().slice(0, 40);
  const chassisKey = normalizeChassisKey(cleanChassis);
  if (!chassisKey) {
    throw new Error('Please enter a valid Chassis Number.');
  }

  const dup = await checkGlobalChassisExists(cleanChassis, input.existingOrders);
  if (dup.exists) {
    throw new Error(
      `Chassis number "${cleanChassis}" is already on ${dup.existingOrderNumber || 'another order'}. Duplicate chassis numbers are blocked.`
    );
  }

  const orderId = generateDocumentId('ord');
  const [orderNumber] = await allocateGlobalOrderNumbers(1, input.existingOrders);
  const trackingCode = generateTrackingCode();
  const todayStr = new Date().toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();

  const curr = normalizeRepCurrency(input.orderCurrency);
  const rate = getRepFxRateFromUsd(curr, input.fxRates);
  const cnfNative = Math.max(0, Math.round(Number(input.cnfPriceNative) || 0));
  const initialPaidNative = Math.max(0, Math.round(Number(input.initialPaidNative) || 0));
  const balanceNative = Math.max(0, cnfNative - initialPaidNative);

  const totalCifUsd = Math.max(0, Math.round(cnfNative / rate));
  const paidUsd = Math.max(0, Math.round(initialPaidNative / rate));
  const balanceUsd = Math.max(0, totalCifUsd - paidUsd);

  const milestone = mapRepStatusToMilestone(input.repStatus);
  const stageIdx = REP_STATUS_ORDER.indexOf(input.repStatus);
  const repStageDates: Partial<Record<RepOrderStatus, string>> = {};
  for (let i = 0; i <= stageIdx; i++) {
    repStageDates[REP_STATUS_ORDER[i]] = todayStr;
  }

  const cleanMake = input.make.trim().slice(0, 48);
  const cleanModel = input.model.trim().slice(0, 64);
  const safeYear = Math.max(1970, Math.min(2035, Math.round(Number(input.year) || new Date().getFullYear())));
  const vehicleTitle = `${safeYear} ${cleanMake} ${cleanModel}`.trim().slice(0, 140);

  const repPayments: RepOrderPayment[] =
    initialPaidNative > 0
      ? [
          {
            id: generateDocumentId('pay'),
            date: todayStr,
            amount: initialPaidNative,
            currency: curr,
            method: 'Bank transfer',
            reference: `INITIAL-${orderNumber}`,
            recordedByUid: input.repUid,
            recordedByName: input.repName,
            createdAt: nowIso,
          },
        ]
      : [];

  const batch = writeBatch(db);

  batch.set(doc(db, 'orders', orderId), {
    orderNumber,
    trackingCode,
    quotationId: '',
    customerId: input.customerId.trim().slice(0, 128),
    customerName: input.customerName.trim().slice(0, 120),
    customerCompany: (input.customerCompany || input.customerName).trim().slice(0, 120),
    buyerType: input.buyerType,
    vehicleId: '',
    vehicleStockCode: cleanChassis,
    chassisCode: cleanChassis,
    vehicleTitle,
    vehicleMake: cleanMake,
    vehicleModel: cleanModel,
    vehicleYear: safeYear,
    vehicleColour: (input.colour || '').trim().slice(0, 48),
    vehicleMileageKm: Math.max(0, Math.round(Number(input.mileageKm) || 0)),
    supplierName: (input.supplierName || 'AA Japan').trim().slice(0, 80),
    auctionAndLot: (input.auctionAndLot || '').trim().slice(0, 80),
    loadingPort: (input.loadingPort || 'Yokohama').trim().slice(0, 80),
    listingType: 'auzio_stock',
    destinationCountry: (input.destinationCountry || 'United Kingdom').trim().slice(0, 80),
    destinationPortId: (input.destinationPortId || 'southampton-uk').trim().slice(0, 64),
    destinationPortName: input.destinationPortName.trim().slice(0, 100),
    shippingMethod: 'roro',
    fobUsd: totalCifUsd,
    freightUsd: 0,
    inspectionUsd: 0,
    insuranceUsd: 0,
    totalCifUsd,
    paidUsd,
    balanceUsd,
    currency: curr,
    orderCurrency: curr,
    cnfPriceNative: cnfNative,
    paidAmountNative: initialPaidNative,
    balanceAmountNative: balanceNative,
    paymentDueDate: (input.paymentDueDate || '').trim().slice(0, 24),
    lockedExchangeRate: rate,
    lockedCurrency: curr,
    lockedRateDate: todayStr,
    dealDate: todayStr,
    authorizedMaxBidUsd: 0,
    placedBidUsd: 0,
    milestone,
    repStatus: input.repStatus,
    repStageDates,
    repPayments,
    repNotes: (input.repNotes || '').trim().slice(0, 1000),
    milestoneHistory: [
      {
        milestone,
        actorName: input.repName,
        actorUid: input.repUid,
        timestamp: nowIso,
        note: `Order created by ${input.repName} (${formatRepMoney(cnfNative, curr)} C&F)`,
      },
    ],
    assignedRepUid: input.repUid,
    assignedRepName: input.repName,
    teamLeadUid: input.teamLeadUid || '',
    vesselName: (input.vesselName || '').trim().slice(0, 100),
    voyageNumber: '',
    blNumber: (input.blNumber || '').trim().slice(0, 48),
    etdDate: (input.etdDate || '').trim().slice(0, 24),
    etaDate: (input.etaDate || '').trim().slice(0, 24),
    scheduleIsEstimate: true,
    archived: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'orderStatus', trackingCode), {
    trackingCode,
    inquiryId: orderId,
    vehicleStockCode: cleanChassis,
    vehicleTitle,
    destinationPortName: input.destinationPortName.trim().slice(0, 100),
    shippingMethod: 'roro',
    quotedCifUsd: totalCifUsd,
    currency: curr,
    milestone,
    vesselName: (input.vesselName || '').trim().slice(0, 100),
    etaDate: (input.etaDate || '').trim().slice(0, 24),
    publicNote: `Order ${orderNumber} is currently ${input.repStatus}.`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'chassisIndex', chassisKey), {
    orderId,
    orderNumber,
    createdByUid: auth.currentUser?.uid || input.repUid,
    createdAt: serverTimestamp(),
  });

  if (initialPaidNative > 0) {
    const finId = generateDocumentId('fin');
    batch.set(doc(db, 'financeRecords', finId), {
      type: 'payment',
      referenceCode: `PAY-${orderNumber}`.slice(0, 32),
      orderId,
      orderNumber,
      counterpartyName: (input.customerCompany || input.customerName).trim().slice(0, 120),
      category: 'Customer Vehicle Payment',
      amountUsd: paidUsd,
      nativeAmount: initialPaidNative,
      lockedExchangeRate: rate,
      currency: curr,
      status: 'reconciled',
      reconciled: true,
      transactionDate: todayStr,
      notes: `Initial payment recorded by ${input.repName} for ${orderNumber}`,
      archived: false,
      createdByUid: auth.currentUser?.uid || input.repUid,
      createdByName: input.repName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `orders/${orderId}`);
  }

  await recordDetailedAuditLog({
    actorRole: input.actorRole,
    actorName: input.repName,
    action: 'sales_rep_order_created',
    targetType: 'order',
    targetId: orderId,
    summary: `${input.repName} created order ${orderNumber} (${vehicleTitle}, Chassis ${cleanChassis}) for ${input.customerName}.`,
  });

  return { orderId, orderNumber };
}

export async function updateSalesRepOrder(params: {
  order: ExportOrder;
  allOrders: ExportOrder[];
  updates: {
    repStatus?: RepOrderStatus;
    vehicleMake?: string;
    vehicleModel?: string;
    vehicleYear?: number;
    vehicleColour?: string;
    vehicleMileageKm?: number;
    chassisCode?: string;
    supplierName?: string;
    auctionAndLot?: string;
    loadingPort?: string;
    destinationPortId?: string;
    destinationPortName?: string;
    destinationCountry?: string;
    vesselName?: string;
    blNumber?: string;
    etdDate?: string;
    etaDate?: string;
    paymentDueDate?: string;
    repNotes?: string;
  };
  actorRole: UserRole;
  actorUid: string;
  actorName: string;
}): Promise<void> {
  const { order, updates } = params;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  let newChassisKey = '';
  if (updates.chassisCode !== undefined) {
    const cleanChassis = updates.chassisCode.trim().toUpperCase().slice(0, 40);
    const oldKey = normalizeChassisKey(order.chassisCode);
    const nextKey = normalizeChassisKey(cleanChassis);
    if (!nextKey) {
      throw new Error('Chassis Number cannot be empty.');
    }
    if (nextKey !== oldKey) {
      const dup = await checkGlobalChassisExists(cleanChassis, params.allOrders, order.id);
      if (dup.exists) {
        throw new Error(
          `Chassis number "${cleanChassis}" is already used on ${dup.existingOrderNumber || 'another order'}.`
        );
      }
      newChassisKey = nextKey;
    }
    payload.chassisCode = cleanChassis;
    payload.vehicleStockCode = cleanChassis;
  }

  const nextMake = updates.vehicleMake !== undefined ? updates.vehicleMake.trim().slice(0, 48) : order.vehicleMake;
  const nextModel = updates.vehicleModel !== undefined ? updates.vehicleModel.trim().slice(0, 64) : order.vehicleModel;
  const nextYear =
    updates.vehicleYear !== undefined
      ? Math.max(1970, Math.min(2035, Math.round(Number(updates.vehicleYear) || new Date().getFullYear())))
      : order.vehicleYear;

  if (updates.vehicleMake !== undefined) payload.vehicleMake = nextMake;
  if (updates.vehicleModel !== undefined) payload.vehicleModel = nextModel;
  if (updates.vehicleYear !== undefined) payload.vehicleYear = nextYear;
  if (nextMake || nextModel || nextYear) {
    const rebuiltTitle = `${nextYear || ''} ${nextMake || ''} ${nextModel || ''}`.trim();
    if (rebuiltTitle) payload.vehicleTitle = rebuiltTitle.slice(0, 140);
  }
  if (updates.vehicleColour !== undefined) payload.vehicleColour = updates.vehicleColour.trim().slice(0, 48);
  if (updates.vehicleMileageKm !== undefined) {
    payload.vehicleMileageKm = Math.max(0, Math.round(Number(updates.vehicleMileageKm) || 0));
  }
  if (updates.supplierName !== undefined) payload.supplierName = updates.supplierName.trim().slice(0, 80);
  if (updates.auctionAndLot !== undefined) payload.auctionAndLot = updates.auctionAndLot.trim().slice(0, 80);
  if (updates.loadingPort !== undefined) payload.loadingPort = updates.loadingPort.trim().slice(0, 80);
  if (updates.destinationPortId !== undefined) payload.destinationPortId = updates.destinationPortId.trim().slice(0, 64);
  if (updates.destinationPortName !== undefined) {
    payload.destinationPortName = updates.destinationPortName.trim().slice(0, 100);
  }
  if (updates.destinationCountry !== undefined) {
    payload.destinationCountry = updates.destinationCountry.trim().slice(0, 80);
  }
  if (updates.vesselName !== undefined) payload.vesselName = updates.vesselName.trim().slice(0, 100);
  if (updates.blNumber !== undefined) payload.blNumber = updates.blNumber.trim().slice(0, 48);
  if (updates.etdDate !== undefined) payload.etdDate = updates.etdDate.trim().slice(0, 24);
  if (updates.etaDate !== undefined) payload.etaDate = updates.etaDate.trim().slice(0, 24);
  if (updates.paymentDueDate !== undefined) payload.paymentDueDate = updates.paymentDueDate.trim().slice(0, 24);
  if (updates.repNotes !== undefined) payload.repNotes = updates.repNotes.trim().slice(0, 1000);

  let nextMilestone = order.milestone;
  if (updates.repStatus) {
    const todayStr = new Date().toISOString().slice(0, 10);
    const nextIdx = REP_STATUS_ORDER.indexOf(updates.repStatus);
    const stageDates: Partial<Record<RepOrderStatus, string>> = {
      ...(order.repStageDates || {}),
    };
    for (let i = 0; i <= nextIdx; i++) {
      const st = REP_STATUS_ORDER[i];
      if (!stageDates[st]) stageDates[st] = todayStr;
    }
    // Clear future stage dates if moving backwards
    for (let i = nextIdx + 1; i < REP_STATUS_ORDER.length; i++) {
      delete stageDates[REP_STATUS_ORDER[i]];
    }
    nextMilestone = mapRepStatusToMilestone(updates.repStatus);
    payload.repStatus = updates.repStatus;
    payload.repStageDates = stageDates;
    payload.milestone = nextMilestone;
    payload.milestoneHistory = [
      ...(order.milestoneHistory || []).slice(-25),
      {
        milestone: nextMilestone,
        actorName: params.actorName,
        actorUid: params.actorUid,
        timestamp: new Date().toISOString(),
        note: `Status updated to ${updates.repStatus}`,
      },
    ];
  }

  try {
    await updateDoc(doc(db, 'orders', order.id), payload);
    if (newChassisKey) {
      await setDoc(doc(db, 'chassisIndex', newChassisKey), {
        orderId: order.id,
        orderNumber: order.orderNumber,
        createdByUid: auth.currentUser?.uid || params.actorUid,
        createdAt: serverTimestamp(),
      });
    }
    if (order.trackingCode) {
      await setDoc(
        doc(db, 'orderStatus', order.trackingCode),
        {
          milestone: nextMilestone,
          vesselName: (updates.vesselName ?? order.vesselName ?? '').trim().slice(0, 100),
          etaDate: (updates.etaDate ?? order.etaDate ?? '').trim().slice(0, 24),
          destinationPortName: (updates.destinationPortName ?? order.destinationPortName ?? '').trim().slice(0, 100),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
  }

  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'sales_rep_order_updated',
    targetType: 'order',
    targetId: order.id,
    summary: `${params.actorName} updated order ${order.orderNumber}.`,
  });
}

export async function updateOrderFinancialValues(params: {
  order: ExportOrder;
  currency: RepOrderCurrency;
  cnfPriceNative: number;
  paidAmountNative: number;
  fxRates?: Record<string, number>;
  actorRole: UserRole;
  actorUid: string;
  actorName: string;
  note?: string;
}): Promise<{
  currency: RepOrderCurrency;
  cnfPriceNative: number;
  paidAmountNative: number;
  balanceAmountNative: number;
  totalCifUsd: number;
  paidUsd: number;
  balanceUsd: number;
}> {
  const { order } = params;
  const prevPricing = getOrderNativePricing(order, params.fxRates);
  const nextCurrency = normalizeRepCurrency(params.currency);
  const roundNext = (val: number) =>
    nextCurrency === 'JPY' ? Math.round(val) : roundExactMoney(val);
  const nextCnf = Math.max(0, roundNext(Number(params.cnfPriceNative) || 0));
  const nextPaid = Math.max(0, roundNext(Number(params.paidAmountNative) || 0));
  const nextBalance = Math.max(0, roundNext(nextCnf - nextPaid));

  const rate = getRepFxRateFromUsd(nextCurrency, params.fxRates);
  const nextTotalCifUsd = Math.max(0, roundExactMoney(nextCnf / rate));
  const nextPaidUsd = Math.max(0, roundExactMoney(nextPaid / rate));
  const nextBalanceUsd = Math.max(0, roundExactMoney(nextTotalCifUsd - nextPaidUsd));

  const prevPaidUsd =
    typeof order.paidUsd === 'number' && Number.isFinite(order.paidUsd)
      ? roundExactMoney(order.paidUsd)
      : roundExactMoney(prevPricing.paid / getRepFxRateFromUsd(prevPricing.currency, params.fxRates));
  const paidDeltaUsd = roundExactMoney(nextPaidUsd - prevPaidUsd);
  const paidDeltaNative =
    prevPricing.currency === nextCurrency
      ? roundExactMoney(nextPaid - prevPricing.paid)
      : roundExactMoney(paidDeltaUsd * rate);

  const nowIso = new Date().toISOString();
  const todayStr = nowIso.slice(0, 10);

  // Reconcile repPayments array so ledger sum always matches nextPaid in nextCurrency
  const existingPayments = Array.isArray(order.repPayments) ? order.repPayments : [];
  let nextPayments: RepOrderPayment[];
  if (nextPaid <= 0) {
    nextPayments = [];
  } else if (prevPricing.currency !== nextCurrency || existingPayments.length <= 1) {
    const baseEntry = existingPayments[0];
    nextPayments = [
      {
        id: baseEntry?.id || generateDocumentId('pay'),
        date: baseEntry?.date || todayStr,
        amount: nextPaid,
        currency: nextCurrency,
        method: baseEntry?.method || 'Bank transfer',
        reference:
          params.note?.trim().slice(0, 80) ||
          baseEntry?.reference ||
          `ADJUSTED-${order.orderNumber}`,
        ...(baseEntry?.proofUrl ? { proofUrl: baseEntry.proofUrl } : {}),
        ...(baseEntry?.proofFileName ? { proofFileName: baseEntry.proofFileName } : {}),
        recordedByUid: params.actorUid,
        recordedByName: params.actorName,
        createdAt: baseEntry?.createdAt || nowIso,
      },
    ];
  } else {
    const existingSum = roundExactMoney(
      existingPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0)
    );
    const diff = roundExactMoney(nextPaid - existingSum);
    if (Math.abs(diff) < 0.005) {
      nextPayments = existingPayments.map((p) => ({ ...p, currency: nextCurrency }));
    } else if (diff > 0) {
      nextPayments = [
        ...existingPayments.map((p) => ({ ...p, currency: nextCurrency })),
        {
          id: generateDocumentId('pay'),
          date: todayStr,
          amount: diff,
          currency: nextCurrency,
          method: 'Bank transfer',
          reference: params.note?.trim().slice(0, 80) || `Financial adjustment (${order.orderNumber})`,
          recordedByUid: params.actorUid,
          recordedByName: params.actorName,
          createdAt: nowIso,
        },
      ];
    } else {
      // Paid total was lowered to fix a typo: consolidate cleanly to the exact corrected paid figure
      nextPayments = [
        {
          id: generateDocumentId('pay'),
          date: todayStr,
          amount: nextPaid,
          currency: nextCurrency,
          method: 'Bank transfer',
          reference: params.note?.trim().slice(0, 80) || `Corrected paid total (${order.orderNumber})`,
          recordedByUid: params.actorUid,
          recordedByName: params.actorName,
          createdAt: nowIso,
        },
      ];
    }
  }

  // Keep fobUsd + freightUsd + inspectionUsd + insuranceUsd aligned with totalCifUsd
  const fixedExtrasUsd =
    (Number(order.freightUsd) || 0) +
    (Number(order.inspectionUsd) || 0) +
    (Number(order.insuranceUsd) || 0);
  const nextFobUsd =
    nextTotalCifUsd >= fixedExtrasUsd
      ? roundExactMoney(nextTotalCifUsd - fixedExtrasUsd)
      : nextTotalCifUsd;
  const resetExtras = nextTotalCifUsd < fixedExtrasUsd;

  const batch = writeBatch(db);
  batch.update(doc(db, 'orders', order.id), {
    currency: nextCurrency,
    orderCurrency: nextCurrency,
    lockedCurrency: nextCurrency,
    lockedExchangeRate: rate,
    lockedRateDate: todayStr,
    cnfPriceNative: nextCnf,
    paidAmountNative: nextPaid,
    balanceAmountNative: nextBalance,
    totalCifUsd: nextTotalCifUsd,
    fobUsd: nextFobUsd,
    ...(resetExtras ? { freightUsd: 0, inspectionUsd: 0, insuranceUsd: 0 } : {}),
    paidUsd: nextPaidUsd,
    balanceUsd: nextBalanceUsd,
    repPayments: nextPayments,
    financialEditedAt: nowIso,
    updatedAt: serverTimestamp(),
  });

  if (order.trackingCode) {
    batch.set(
      doc(db, 'orderStatus', order.trackingCode),
      {
        quotedCifUsd: nextTotalCifUsd,
        currency: nextCurrency,
        lockedCurrency: nextCurrency,
        lockedExchangeRate: rate,
        lockedRateDate: todayStr,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  // Sync payment delta to Accounts (financeRecords) so Accounts & KPI dashboards stay aligned in real time
  if (Math.abs(paidDeltaUsd) >= 0.01) {
    const finId = generateDocumentId('fin');
    batch.set(doc(db, 'financeRecords', finId), {
      type: 'payment',
      referenceCode: `ADJ-${order.orderNumber}-${Date.now().toString().slice(-4)}`.slice(0, 32),
      orderId: order.id,
      orderNumber: order.orderNumber,
      counterpartyName: (order.customerCompany || order.customerName || 'Customer').trim().slice(0, 120),
      category: 'Financial Value Adjustment',
      amountUsd: paidDeltaUsd,
      nativeAmount: paidDeltaNative,
      lockedExchangeRate: rate,
      currency: nextCurrency,
      status: 'reconciled',
      reconciled: true,
      verifiedByName: params.actorName,
      verifiedAt: nowIso,
      transactionDate: todayStr,
      notes:
        params.note?.trim().slice(0, 240) ||
        `Financial edit on ${order.orderNumber}: C&F ${formatRepMoney(nextCnf, nextCurrency)}, Paid ${formatRepMoney(nextPaid, nextCurrency)} (by ${params.actorName})`,
      archived: false,
      createdByUid: auth.currentUser?.uid || params.actorUid,
      createdByName: params.actorName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
  }

  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'order_financials_updated',
    targetType: 'order',
    targetId: order.id,
    summary: `${params.actorName} updated ${order.orderNumber} financials to C&F ${formatRepMoney(nextCnf, nextCurrency)} / Paid ${formatRepMoney(nextPaid, nextCurrency)} (Due ${formatRepMoney(nextBalance, nextCurrency)}).`,
    before: {
      currency: prevPricing.currency,
      cnfPriceNative: prevPricing.cnf,
      paidAmountNative: prevPricing.paid,
      balanceAmountNative: prevPricing.balance,
    },
    after: {
      currency: nextCurrency,
      cnfPriceNative: nextCnf,
      paidAmountNative: nextPaid,
      balanceAmountNative: nextBalance,
    },
  });

  return {
    currency: nextCurrency,
    cnfPriceNative: nextCnf,
    paidAmountNative: nextPaid,
    balanceAmountNative: nextBalance,
    totalCifUsd: nextTotalCifUsd,
    paidUsd: nextPaidUsd,
    balanceUsd: nextBalanceUsd,
  };
}

export async function updateCustomerFinancialOverride(params: {
  customer: UserProfile;
  currency: RepOrderCurrency;
  customTotalValueNative: number | null;
  customTotalPaidNative: number | null;
  actorRole: UserRole;
  actorName: string;
}): Promise<void> {
  const { customer } = params;
  const nextCurrency = normalizeRepCurrency(params.currency);
  const isClearing =
    params.customTotalValueNative === null && params.customTotalPaidNative === null;

  const payload: Record<string, unknown> = isClearing
    ? {
        customTotalValueNative: null,
        customTotalPaidNative: null,
        customFinancialCurrency: null,
        updatedAt: serverTimestamp(),
      }
    : {
        preferredCurrency: nextCurrency,
        customFinancialCurrency: nextCurrency,
        customTotalValueNative:
          params.customTotalValueNative !== null
            ? Math.max(
                0,
                nextCurrency === 'JPY'
                  ? Math.round(Number(params.customTotalValueNative) || 0)
                  : roundExactMoney(Number(params.customTotalValueNative) || 0)
              )
            : null,
        customTotalPaidNative:
          params.customTotalPaidNative !== null
            ? Math.max(
                0,
                nextCurrency === 'JPY'
                  ? Math.round(Number(params.customTotalPaidNative) || 0)
                  : roundExactMoney(Number(params.customTotalPaidNative) || 0)
              )
            : null,
        updatedAt: serverTimestamp(),
      };

  try {
    await updateDoc(doc(db, 'users', customer.uid), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${customer.uid}`);
  }

  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: isClearing ? 'customer_financial_override_cleared' : 'customer_financial_override_updated',
    targetType: 'user',
    targetId: customer.uid,
    summary: isClearing
      ? `${params.actorName} reset ${customer.displayName}'s totals back to automatic car order sum.`
      : `${params.actorName} updated ${customer.displayName}'s custom financial totals (${nextCurrency}).`,
  });
}

export async function addSalesRepOrderPayment(params: {
  order: ExportOrder;
  date: string;
  amount: number;
  method: RepPaymentMethod;
  reference: string;
  proofFile?: File | null;
  fxRates?: Record<string, number>;
  actorRole: UserRole;
  actorUid: string;
  actorName: string;
}): Promise<RepOrderPayment> {
  const { order } = params;
  const pricing = getOrderJpyPricing(order, params.fxRates);
  const amount = Math.max(0, Math.round(Number(params.amount) || 0));
  if (amount <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }

  let proofUrl = '';
  let proofFileName = '';
  if (params.proofFile) {
    const uploaded = await uploadFileAsset(`payment-proofs/${order.id}`, params.proofFile);
    proofUrl = uploaded.url;
    proofFileName = uploaded.fileName;
  }

  const nowIso = new Date().toISOString();
  const cleanDate = (params.date || nowIso.slice(0, 10)).trim().slice(0, 24);
  const cleanRef = params.reference.trim().slice(0, 80) || `PAY-${Date.now().toString().slice(-6)}`;

  const newPayment: RepOrderPayment = {
    id: generateDocumentId('pay'),
    date: cleanDate,
    amount,
    currency: 'JPY',
    method: params.method,
    reference: cleanRef,
    ...(proofUrl ? { proofUrl, proofFileName } : {}),
    recordedByUid: params.actorUid,
    recordedByName: params.actorName,
    createdAt: nowIso,
  };

  // Normalize any prior payments into JPY so all ledger items share a single ¥ currency
  const rawExistingList = Array.isArray(order.repPayments) ? order.repPayments : [];
  const existingList: RepOrderPayment[] = rawExistingList.map((p) => {
    const pCurr = normalizeRepCurrency(p.currency || order.orderCurrency || order.currency || 'JPY');
    if (pCurr === 'JPY') return { ...p, amount: Math.round(Number(p.amount) || 0), currency: 'JPY' };
    return {
      ...p,
      amount: Math.round(convertRepMoney(Number(p.amount) || 0, pCurr, 'JPY', params.fxRates)),
      currency: 'JPY',
    };
  });

  const priorLegacyPaid =
    existingList.length === 0 && pricing.paid > 0 ? Math.round(pricing.paid) : 0;
  const nextPayments = [...existingList, newPayment].slice(-50);
  const nextPaidNative = Math.round(
    priorLegacyPaid + nextPayments.reduce((sum, p) => sum + Math.round(Number(p.amount) || 0), 0)
  );
  const nextBalanceNative = Math.max(0, Math.round(pricing.cnf - nextPaidNative));

  const rate = getRepFxRateFromUsd('JPY', params.fxRates);
  const amountUsd = Math.max(0.01, roundExactMoney(amount / rate));
  const nextPaidUsd = Math.max(0, roundExactMoney(nextPaidNative / rate));
  const nextTotalCifUsd = Math.max(0, roundExactMoney(pricing.cnf / rate));
  const nextBalanceUsd = Math.max(0, roundExactMoney(nextTotalCifUsd - nextPaidUsd));

  const batch = writeBatch(db);
  batch.update(doc(db, 'orders', order.id), {
    currency: 'JPY',
    orderCurrency: 'JPY',
    lockedCurrency: 'JPY',
    lockedExchangeRate: rate,
    cnfPriceNative: pricing.cnf,
    paidAmountNative: nextPaidNative,
    balanceAmountNative: nextBalanceNative,
    totalCifUsd: nextTotalCifUsd,
    paidUsd: nextPaidUsd,
    balanceUsd: nextBalanceUsd,
    repPayments: nextPayments,
    financialEditedAt: nowIso,
    updatedAt: serverTimestamp(),
  });

  const finId = generateDocumentId('fin');
  batch.set(doc(db, 'financeRecords', finId), {
    type: 'payment',
    referenceCode: cleanRef.slice(0, 32),
    orderId: order.id,
    orderNumber: order.orderNumber,
    counterpartyName: (order.customerCompany || order.customerName).trim().slice(0, 120),
    category: 'Customer Vehicle Payment',
    amountUsd,
    nativeAmount: amount,
    lockedExchangeRate: rate,
    currency: 'JPY',
    status: 'reconciled',
    reconciled: true,
    verifiedByName: params.actorName,
    verifiedAt: nowIso,
    transactionDate: cleanDate,
    notes: `${params.method} · Ref: ${cleanRef}${proofFileName ? ` · Proof: ${proofFileName}` : ''}`,
    archived: false,
    createdByUid: auth.currentUser?.uid || params.actorUid,
    createdByName: params.actorName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
  }

  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'sales_rep_payment_recorded',
    targetType: 'order',
    targetId: order.id,
    summary: `${params.actorName} recorded ${formatRepMoney(amount, pricing.currency)} (${params.method}) on ${order.orderNumber}.`,
  });

  return newPayment;
}

export async function uploadSalesRepOrderPaper(params: {
  order: ExportOrder;
  docType: 'commercial_invoice' | 'export_certificate' | 'bill_of_lading';
  file: File;
  actorRole: UserRole;
  actorUid: string;
  actorName: string;
}): Promise<string> {
  const { order, docType, file } = params;
  const labelMap: Record<typeof docType, string> = {
    commercial_invoice: 'Invoice',
    export_certificate: 'Export Certificate',
    bill_of_lading: 'Bill of Lading',
  };

  const uploaded = await uploadFileAsset(`export-documents/${order.id}`, file);
  const docId = generateDocumentId('doc');
  const title = `${labelMap[docType]} — ${order.orderNumber}`.slice(0, 140);

  try {
    await setDoc(doc(db, 'documents', docId), {
      linkType: 'order',
      orderId: order.id,
      orderNumber: order.orderNumber,
      customerId: order.customerId || '',
      clientName: order.customerCompany || order.customerName,
      chassisCode: (order.chassisCode || order.vehicleStockCode || '').toUpperCase().slice(0, 60),
      containerId: order.containerId || '',
      containerNumber: order.containerNumber || '',
      title,
      docType,
      fileName: uploaded.fileName.slice(0, 160),
      fileUrl: uploaded.url,
      fileSizeBytes: Math.max(0, Math.round(file.size || 0)),
      mimeType: (file.type || 'application/octet-stream').slice(0, 120),
      isCustomerVisible: false,
      uploadedByUid: auth.currentUser?.uid || params.actorUid,
      uploadedByName: params.actorName.trim().slice(0, 100),
      notes: `Uploaded from Sales Rep Orders tab for ${order.vehicleTitle}.`,
      version: 1,
      previousVersions: [],
      viewLogs: [],
      archived: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `documents/${docId}`);
  }

  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'sales_rep_paper_uploaded',
    targetType: 'document',
    targetId: docId,
    summary: `${params.actorName} uploaded ${labelMap[docType]} (${uploaded.fileName}) for ${order.orderNumber}.`,
  });

  return docId;
}

export interface BulkRepOrderImportRow {
  customerName: string;
  customerId?: string;
  customerCompany?: string;
  buyerType?: 'dealer' | 'customer';
  make: string;
  model: string;
  year: number;
  chassisCode: string;
  supplierName: string;
  cnfPriceNative: number;
  currency: RepOrderCurrency;
  paidAmountNative: number;
  destinationPortName: string;
  repStatus: RepOrderStatus;
}

export async function bulkImportSalesRepOrders(params: {
  rows: BulkRepOrderImportRow[];
  existingOrders: ExportOrder[];
  fxRates?: Record<string, number>;
  repUid: string;
  repName: string;
  teamLeadUid?: string;
  actorRole: UserRole;
}): Promise<{ importedCount: number; skippedDuplicates: number }> {
  const runningOrders = [...params.existingOrders];
  const seenKeys = new Set<string>(
    params.existingOrders
      .filter((o) => !o.archived && o.chassisCode)
      .map((o) => normalizeChassisKey(o.chassisCode))
  );

  const validRows: Array<BulkRepOrderImportRow & { chassisKey: string; cleanChassis: string }> = [];
  let skippedDuplicates = 0;

  for (const row of params.rows) {
    const cleanChassis = row.chassisCode.trim().toUpperCase().slice(0, 40);
    const key = normalizeChassisKey(cleanChassis);
    if (!key || !row.customerName.trim() || !row.make.trim()) {
      skippedDuplicates++;
      continue;
    }
    if (seenKeys.has(key)) {
      skippedDuplicates++;
      continue;
    }
    const globalCheck = await checkGlobalChassisExists(cleanChassis, runningOrders);
    if (globalCheck.exists) {
      skippedDuplicates++;
      continue;
    }
    seenKeys.add(key);
    validRows.push({ ...row, chassisKey: key, cleanChassis });
  }

  if (validRows.length === 0) {
    return { importedCount: 0, skippedDuplicates };
  }

  const todayStr = new Date().toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();
  let importedCount = 0;
  const allocatedNumbers = await allocateGlobalOrderNumbers(
    validRows.length,
    params.existingOrders
  );
  let allocIdx = 0;
  const CHUNK_SIZE = 70; // up to 4 writes per row = 280 ops (< 500 Firestore batch cap)

  for (let start = 0; start < validRows.length; start += CHUNK_SIZE) {
    const chunk = validRows.slice(start, start + CHUNK_SIZE);
    const batch = writeBatch(db);

    for (const row of chunk) {
      const orderId = generateDocumentId('ord');
      const orderNumber = allocatedNumbers[allocIdx++];
      const trackingCode = generateTrackingCode();
      const curr = normalizeRepCurrency(row.currency);
      const rate = getRepFxRateFromUsd(curr, params.fxRates);
      const cnfNative = Math.max(0, Math.round(Number(row.cnfPriceNative) || 0));
      const paidNative = Math.max(0, Math.round(Number(row.paidAmountNative) || 0));
      const balanceNative = Math.max(0, cnfNative - paidNative);
      const totalCifUsd = Math.max(0, Math.round(cnfNative / rate));
      const paidUsd = Math.max(0, Math.round(paidNative / rate));
      const balanceUsd = Math.max(0, totalCifUsd - paidUsd);

      const safeYear = Math.max(1970, Math.min(2035, Math.round(Number(row.year) || new Date().getFullYear())));
      const cleanMake = row.make.trim().slice(0, 48);
      const cleanModel = row.model.trim().slice(0, 64);
      const vehicleTitle = `${safeYear} ${cleanMake} ${cleanModel}`.trim().slice(0, 140);
      const milestone = mapRepStatusToMilestone(row.repStatus);
      const stageIdx = REP_STATUS_ORDER.indexOf(row.repStatus);
      const repStageDates: Partial<Record<RepOrderStatus, string>> = {};
      for (let i = 0; i <= stageIdx; i++) {
        repStageDates[REP_STATUS_ORDER[i]] = todayStr;
      }

      const repPayments: RepOrderPayment[] =
        paidNative > 0
          ? [
              {
                id: generateDocumentId('pay'),
                date: todayStr,
                amount: paidNative,
                currency: curr,
                method: 'Bank transfer',
                reference: `IMPORT-${orderNumber}`,
                recordedByUid: params.repUid,
                recordedByName: params.repName,
                createdAt: nowIso,
              },
            ]
          : [];

      batch.set(doc(db, 'orders', orderId), {
        orderNumber,
        trackingCode,
        quotationId: '',
        customerId: row.customerId || '',
        customerName: row.customerName.trim().slice(0, 120),
        customerCompany: (row.customerCompany || row.customerName).trim().slice(0, 120),
        buyerType: row.buyerType || 'dealer',
        vehicleId: '',
        vehicleStockCode: row.cleanChassis,
        chassisCode: row.cleanChassis,
        vehicleTitle,
        vehicleMake: cleanMake,
        vehicleModel: cleanModel,
        vehicleYear: safeYear,
        vehicleColour: '',
        vehicleMileageKm: 0,
        supplierName: (row.supplierName || 'AA Japan').trim().slice(0, 80),
        auctionAndLot: '',
        loadingPort: 'Yokohama',
        listingType: 'auzio_stock',
        destinationCountry: '',
        destinationPortId: 'custom-port',
        destinationPortName: (row.destinationPortName || 'Southampton').trim().slice(0, 100),
        shippingMethod: 'roro',
        fobUsd: totalCifUsd,
        freightUsd: 0,
        inspectionUsd: 0,
        insuranceUsd: 0,
        totalCifUsd,
        paidUsd,
        balanceUsd,
        currency: curr,
        orderCurrency: curr,
        cnfPriceNative: cnfNative,
        paidAmountNative: paidNative,
        balanceAmountNative: balanceNative,
        paymentDueDate: '',
        lockedExchangeRate: rate,
        lockedCurrency: curr,
        lockedRateDate: todayStr,
        dealDate: todayStr,
        authorizedMaxBidUsd: 0,
        placedBidUsd: 0,
        milestone,
        repStatus: row.repStatus,
        repStageDates,
        repPayments,
        repNotes: 'Imported from Excel spreadsheet.',
        milestoneHistory: [
          {
            milestone,
            actorName: params.repName,
            actorUid: params.repUid,
            timestamp: nowIso,
            note: `Imported from Excel by ${params.repName}`,
          },
        ],
        assignedRepUid: params.repUid,
        assignedRepName: params.repName,
        teamLeadUid: params.teamLeadUid || '',
        vesselName: '',
        voyageNumber: '',
        blNumber: '',
        etdDate: '',
        etaDate: '',
        scheduleIsEstimate: true,
        archived: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'orderStatus', trackingCode), {
        trackingCode,
        inquiryId: orderId,
        vehicleStockCode: row.cleanChassis,
        vehicleTitle,
        destinationPortName: (row.destinationPortName || 'Southampton').trim().slice(0, 100),
        shippingMethod: 'roro',
        quotedCifUsd: totalCifUsd,
        currency: curr,
        milestone,
        vesselName: '',
        etaDate: '',
        publicNote: `Order ${orderNumber} imported.`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'chassisIndex', row.chassisKey), {
        orderId,
        orderNumber,
        createdByUid: auth.currentUser?.uid || params.repUid,
        createdAt: serverTimestamp(),
      });

      if (paidNative > 0) {
        const finId = generateDocumentId('fin');
        batch.set(doc(db, 'financeRecords', finId), {
          type: 'payment',
          referenceCode: `IMP-${orderNumber}`.slice(0, 32),
          orderId,
          orderNumber,
          counterpartyName: (row.customerCompany || row.customerName).trim().slice(0, 120),
          category: 'Customer Vehicle Payment',
          amountUsd: paidUsd,
          nativeAmount: paidNative,
          lockedExchangeRate: rate,
          currency: curr,
          status: 'reconciled',
          reconciled: true,
          transactionDate: todayStr,
          notes: `Imported paid amount for ${orderNumber}`,
          archived: false,
          createdByUid: auth.currentUser?.uid || params.repUid,
          createdByName: params.repName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      runningOrders.push({
        id: orderId,
        orderNumber,
        trackingCode,
        quotationId: '',
        customerId: row.customerId || '',
        customerName: row.customerName,
        customerCompany: row.customerCompany || row.customerName,
        vehicleId: '',
        vehicleStockCode: row.cleanChassis,
        chassisCode: row.cleanChassis,
        vehicleTitle,
        listingType: 'auzio_stock',
        destinationCountry: '',
        destinationPortId: 'custom-port',
        destinationPortName: row.destinationPortName || 'Southampton',
        shippingMethod: 'roro',
        fobUsd: totalCifUsd,
        freightUsd: 0,
        inspectionUsd: 0,
        insuranceUsd: 0,
        totalCifUsd,
        paidUsd,
        balanceUsd,
        currency: curr,
        orderCurrency: curr,
        cnfPriceNative: cnfNative,
        paidAmountNative: paidNative,
        balanceAmountNative: balanceNative,
        authorizedMaxBidUsd: 0,
        placedBidUsd: 0,
        milestone,
        repStatus: row.repStatus,
        vesselName: '',
        voyageNumber: '',
        blNumber: '',
        etdDate: '',
        etaDate: '',
        scheduleIsEstimate: true,
      });

      importedCount++;
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'orders');
    }
  }

  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.repName,
    action: 'sales_rep_orders_excel_imported',
    targetType: 'order',
    targetId: 'excel_import',
    summary: `${params.repName} imported ${importedCount} order(s) from Excel (${skippedDuplicates} duplicate/invalid skipped).`,
  });

  return { importedCount, skippedDuplicates };
}

function getOrderChronoTimestampMs(data: Record<string, unknown>): number {
  const created = data.createdAt;
  if (created && typeof created === 'object') {
    if ('toMillis' in created && typeof (created as Timestamp).toMillis === 'function') {
      const ms = (created as Timestamp).toMillis();
      if (Number.isFinite(ms) && ms > 0) return ms;
    }
    if ('seconds' in created && typeof (created as { seconds?: unknown }).seconds === 'number') {
      const ms = (created as { seconds: number }).seconds * 1000;
      if (Number.isFinite(ms) && ms > 0) return ms;
    }
  } else if (typeof created === 'string' && created.trim()) {
    const ms = Date.parse(created);
    if (Number.isFinite(ms) && ms > 0) return ms;
  }

  for (const dateField of ['dealDate', 'lockedRateDate'] as const) {
    const raw = data[dateField];
    if (typeof raw === 'string' && raw.trim()) {
      const ms = Date.parse(raw);
      if (Number.isFinite(ms) && ms > 0) return ms;
    }
  }

  return 0;
}

/**
 * Fetches every document in the `orders` collection, sorts chronologically
 * from oldest to newest (by `createdAt` or `dealDate`), updates ONLY the
 * `orderNumber` field sequentially (`AUZ-ORD-0001`, `AUZ-ORD-0002`, ...),
 * and sets `counters/orders.lastNumber` to the total order count.
 * Every other field (customer, vehicle, chassis, financials, payments,
 * documents, stage) remains 100% untouched.
 */
export async function renumberAllOrdersSequentially(params: {
  actorRole: UserRole;
  actorName: string;
}): Promise<{
  totalOrders: number;
  updatedCount: number;
  lastOrderNumber: string;
}> {
  let snapshot;
  try {
    snapshot = await getDocs(collection(db, 'orders'));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'orders');
  }

  const allDocs = snapshot.docs.map((docSnap) => {
    const data = docSnap.data() as Record<string, unknown>;
    return {
      id: docSnap.id,
      currentOrderNumber: typeof data.orderNumber === 'string' ? data.orderNumber : '',
      sortMs: getOrderChronoTimestampMs(data),
    };
  });

  // Sort oldest -> newest, with deterministic doc ID tie-breaker
  allDocs.sort((a, b) => {
    if (a.sortMs !== b.sortMs) return a.sortMs - b.sortMs;
    return a.id.localeCompare(b.id);
  });

  const totalOrders = allDocs.length;
  const pendingUpdates: Array<{ id: string; nextOrderNumber: string }> = [];

  for (let idx = 0; idx < allDocs.length; idx++) {
    const item = allDocs[idx];
    const nextOrderNumber = formatOrderNumber(idx + 1);
    if (item.currentOrderNumber !== nextOrderNumber) {
      pendingUpdates.push({ id: item.id, nextOrderNumber });
    }
  }

  // Commit ONLY `orderNumber` updates in safe chunks (<= 400 ops per Firestore batch)
  const CHUNK_SIZE = 400;
  for (let start = 0; start < pendingUpdates.length; start += CHUNK_SIZE) {
    const chunk = pendingUpdates.slice(start, start + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const upd of chunk) {
      batch.update(doc(db, 'orders', upd.id), {
        orderNumber: upd.nextOrderNumber,
      });
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'orders');
    }
  }

  // Set global counter doc to exact total order count
  try {
    await setDoc(
      doc(db, 'counters', 'orders'),
      {
        lastNumber: totalOrders,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'counters/orders');
  }

  const lastOrderNumber = totalOrders > 0 ? formatOrderNumber(totalOrders) : 'None';

  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'orders_renumbered_sequentially',
    targetType: 'order',
    targetId: 'counters/orders',
    summary: `${params.actorName} renumbered ${pendingUpdates.length} of ${totalOrders} orders sequentially (AUZ-ORD-0001 to ${lastOrderNumber}) and synced counters/orders.lastNumber = ${totalOrders}.`,
    after: {
      totalOrders,
      updatedCount: pendingUpdates.length,
      lastNumber: totalOrders,
      lastOrderNumber,
    },
  });

  return {
    totalOrders,
    updatedCount: pendingUpdates.length,
    lastOrderNumber,
  };
}

// Re-export recordAuditLog & atomic order number helpers for convenience
export { allocateGlobalOrderNumbers, formatOrderNumber, recordAuditLog };
