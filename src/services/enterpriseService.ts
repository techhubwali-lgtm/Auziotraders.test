import {
  collection,
  doc,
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
} from '../lib/firebase';
import {
  generateDocumentId,
  generateTrackingCode,
  recordAuditLog,
} from './firestoreService';
import type {
  BankingSettingsDoc,
  CmsVersionRecord,
  CompanySettings,
  ContainerShipment,
  ContainerStage,
  CurrencyCode,
  ExportDocType,
  ExportDocument,
  ExportOrder,
  FinanceRecord,
  HrAttendanceRecord,
  HrEmployee,
  HrLeaveRequest,
  HrPayrollRun,
  HrPrivateRecord,
  KycSubmission,
  LandingPageContent,
  PersistedUserRole,
  SalesPreviousWork,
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
  let maxNum = 0;
  for (const e of employees) {
    const m = /^AUZ-EMP-(\d+)$/i.exec(e.employeeCode || '');
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `AUZ-EMP-${String(maxNum + 1).padStart(3, '0')}`;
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

export async function createConnectedExportOrder(params: {
  existingOrders: ExportOrder[];
  existingFinance: FinanceRecord[];
  invoicePrefix?: string;
  customerId: string;
  customerName: string;
  customerCompany: string;
  vehicleId?: string;
  vehicleStockCode: string;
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
}): Promise<{ orderId: string; orderNumber: string; trackingCode: string }> {
  const orderId = generateDocumentId('ord');
  const orderNumber = generateNextOrderNumber(params.existingOrders);
  const trackingCode = generateTrackingCode();
  const totalCifUsd = Math.round(
    (params.fobUsd || 0) +
      (params.freightUsd || 0) +
      (params.inspectionUsd || 0) +
      (params.insuranceUsd || 0)
  );
  const milestone: TradeOrderMilestone = params.initialMilestone || 'vehicle_purchased';
  const nowIso = new Date().toISOString();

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
    vehicleTitle: params.vehicleTitle.trim().slice(0, 140),
    listingType: params.listingType,
    destinationCountry: params.destinationCountry.trim().slice(0, 80),
    destinationPortId: params.destinationPortId.trim().slice(0, 64),
    destinationPortName: params.destinationPortName.trim().slice(0, 100),
    shippingMethod: params.shippingMethod,
    fobUsd: Math.round(params.fobUsd || 0),
    freightUsd: Math.round(params.freightUsd || 0),
    inspectionUsd: Math.round(params.inspectionUsd || 0),
    insuranceUsd: Math.round(params.insuranceUsd || 0),
    totalCifUsd,
    paidUsd: 0,
    balanceUsd: totalCifUsd,
    currency: params.currency || 'GBP',
    lockedExchangeRate: params.lockedExchangeRate || 1,
    lockedCurrency: params.currency || 'GBP',
    lockedRateDate: nowIso.slice(0, 10),
    authorizedMaxBidUsd: Math.round(params.authorizedMaxBidUsd || 0),
    placedBidUsd: Math.round(params.placedBidUsd || 0),
    milestone,
    milestoneHistory: [
      {
        milestone,
        actorName: params.actorName,
        actorUid: auth.currentUser?.uid || params.assignedRepUid,
        timestamp: nowIso,
        note: 'Order created',
      },
    ],
    assignedRepUid: params.assignedRepUid,
    assignedRepName: params.assignedRepName,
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
    vehicleStockCode: params.vehicleStockCode,
    vehicleTitle: params.vehicleTitle,
    destinationPortName: params.destinationPortName,
    shippingMethod: params.shippingMethod,
    quotedCifUsd: totalCifUsd,
    currency: params.currency || 'GBP',
    milestone,
    vesselName: '',
    etaDate: '',
    publicNote: `Order ${orderNumber} created and active.`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Auto-update physical vehicle status to reserved/sold if linked
  if (params.vehicleId && !params.vehicleId.startsWith('live-')) {
    batch.update(doc(db, 'vehicles', params.vehicleId), {
      status: 'reserved',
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
    counterpartyName: params.customerCompany || params.customerName,
    category: 'Vehicle Export Proforma',
    amountUsd: totalCifUsd,
    nativeAmount: Math.round(totalCifUsd * (params.lockedExchangeRate || 1)),
    lockedExchangeRate: params.lockedExchangeRate || 1,
    currency: params.currency || 'GBP',
    status: 'pending',
    reconciled: false,
    transactionDate: nowIso.slice(0, 10),
    dueDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    notes: `Auto-generated from ${orderNumber} (${params.vehicleTitle})`,
    archived: false,
    createdByUid: auth.currentUser?.uid || params.assignedRepUid,
    createdByName: params.actorName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await batch.commit();
  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'order_created',
    targetType: 'order',
    targetId: orderId,
    summary: `Created connected order ${orderNumber} (${params.vehicleTitle}) and auto-issued Proforma ${invCode}.`,
    after: { orderNumber, totalCifUsd, invoiceCode: invCode },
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
  const payload = {
    containerNumber: params.input.containerNumber.trim().toUpperCase().slice(0, 32),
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

  // Cascade container stage, vessel, B/L, ETD, ETA to every linked order!
  const targetMilestone = CONTAINER_STAGE_TO_ORDER_MILESTONE[payload.stage];
  for (const order of params.linkedOrders) {
    if (!payload.orderIds.includes(order.id)) continue;
    batch.update(doc(db, 'orders', order.id), {
      containerId: id,
      containerNumber: payload.containerNumber,
      vesselName: payload.vesselName,
      vesselMmsi: payload.mmsiNumber,
      voyageNumber: payload.voyageNumber,
      blNumber: payload.blNumber,
      etdDate: payload.etdDate,
      etaDate: payload.etaDate,
      milestone: targetMilestone,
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
        shippingMethod: order.shippingMethod,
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

  await batch.commit();
  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: params.existing ? 'container_updated' : 'container_created',
    targetType: 'container',
    targetId: id,
    summary: `${params.existing ? 'Updated' : 'Created'} container ${payload.containerNumber} (${payload.stage}, ${payload.orderIds.length} linked cars, discharge ${payload.dischargePort}).`,
    before: params.existing ? { stage: params.existing.stage, etaDate: params.existing.etaDate } : null,
    after: { stage: payload.stage, etaDate: payload.etaDate, orderCount: payload.orderIds.length },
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
  orderId: string;
  orderNumber: string;
  customerId: string;
  chassisCode?: string;
  containerId?: string;
  title: string;
  docType: ExportDocType;
  fileName: string;
  fileUrl: string;
  uploadedByName: string;
  notes: string;
  actorRole: UserRole;
}): Promise<string> {
  const id = generateDocumentId('doc');
  // Rule: Every uploaded document defaults to Internal only (isCustomerVisible: false)
  await setDoc(doc(db, 'documents', id), {
    orderId: input.orderId,
    orderNumber: input.orderNumber.trim().slice(0, 32),
    customerId: input.customerId,
    chassisCode: (input.chassisCode || '').trim().toUpperCase().slice(0, 40),
    containerId: (input.containerId || '').trim().slice(0, 60),
    title: input.title.trim().slice(0, 120),
    docType: input.docType,
    fileName: input.fileName.trim().slice(0, 120),
    fileUrl: input.fileUrl,
    isCustomerVisible: false,
    uploadedByName: input.uploadedByName.trim().slice(0, 100),
    notes: input.notes.trim().slice(0, 400),
    version: 1,
    previousVersions: [],
    viewLogs: [],
    archived: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await recordDetailedAuditLog({
    actorRole: input.actorRole,
    actorName: input.uploadedByName,
    action: 'document_uploaded',
    targetType: 'document',
    targetId: id,
    summary: `Uploaded "${input.title}" (${input.docType}) for ${input.orderNumber} — Default: Internal Only.`,
  });
  return id;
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

export async function createEmployeeWithRealLogin(params: {
  existingEmployees: HrEmployee[];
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
  commissionRatePct: number;
  bankName?: string;
  bankAccountNumber?: string;
  notes?: string;
  actorRole: UserRole;
  actorName: string;
}): Promise<{ employeeId: string; authUid: string; employeeCode: string; resetEmailSent: boolean }> {
  // 1. Provision real Firebase Auth account using isolated secondary app (HR stays logged in)
  const { uid: authUid, resetEmailSent } = await provisionEmployeeAuthAccount(params.email);

  const employeeId = authUid;
  const employeeCode = generateNextEmployeeCode(params.existingEmployees);
  const baseSalaryUsd = Math.round((params.baseSalaryPkr || 0) / Math.max(1, params.fxPkrPerUsd || 278));

  const batch = writeBatch(db);
  // 2. Write Users & Roles document
  batch.set(doc(db, 'users', authUid), {
    uid: authUid,
    email: params.email.trim().toLowerCase(),
    displayName: params.fullName.trim(),
    role: params.role,
    department: params.department,
    employeeCode,
    reportingManagerName: params.teamLeadName || '',
    teamLeadUid: params.teamLeadUid || '',
    accountStatus: 'active',
    companyName: 'Auzio Traders',
    country: 'Pakistan',
    defaultPortId: 'southampton-uk',
    phone: params.phone.trim(),
    consigneeAddress: '',
    assignedRepName: '',
    assignedRepEmail: '',
    verified: true,
    archived: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 3. Write HR Employee public roster doc
  batch.set(doc(db, 'hrEmployees', employeeId), {
    authUid,
    employeeCode,
    fullName: params.fullName.trim(),
    email: params.email.trim().toLowerCase(),
    phone: params.phone.trim(),
    department: params.department,
    jobTitle: params.jobTitle.trim(),
    role: params.role,
    teamLeadUid: params.teamLeadUid || '',
    teamLeadName: params.teamLeadName || '',
    status: 'active',
    baseSalaryUsd,
    baseSalaryPkr: Math.round(params.baseSalaryPkr || 0),
    commissionRatePct: Number(params.commissionRatePct) || 0,
    attendanceDaysThisMonth: 0,
    leaveDaysRemaining: 24,
    annualLeaveBalance: 14,
    sickLeaveBalance: 6,
    casualLeaveBalance: 4,
    performanceRating: 0,
    joinedDate: params.joinedDate,
    notes: (params.notes || '').trim().slice(0, 600),
    archived: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 4. Write Restricted HR Private doc (CNIC, address, PKR salary, bank)
  batch.set(doc(db, 'hrPrivate', employeeId), {
    cnic: params.cnic.trim().slice(0, 32),
    homeAddress: params.homeAddress.trim().slice(0, 240),
    baseSalaryPkr: Math.round(params.baseSalaryPkr || 0),
    bankName: (params.bankName || '').trim().slice(0, 80),
    bankAccountNumber: (params.bankAccountNumber || '').trim().slice(0, 60),
    updatedAt: serverTimestamp(),
  });

  await batch.commit();
  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'employee_created_with_login',
    targetType: 'hrEmployee',
    targetId: employeeId,
    summary: `Created employee ${params.fullName} (${employeeCode}, role: ${params.role}) with Firebase Auth login. Password-set email sent: ${resetEmailSent}.`,
    after: { employeeCode, role: params.role, department: params.department },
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
  const batch = writeBatch(db);
  batch.set(
    doc(db, 'hrEmployees', params.employee.id),
    {
      ...params.updates,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  const userUid = params.employee.authUid || params.employee.id;
  if (params.updates.role || params.updates.fullName || params.updates.department || params.updates.status) {
    batch.set(
      doc(db, 'users', userUid),
      {
        ...(params.updates.role ? { role: params.updates.role } : {}),
        ...(params.updates.fullName ? { displayName: params.updates.fullName } : {}),
        ...(params.updates.department ? { department: params.updates.department } : {}),
        ...(params.updates.teamLeadUid !== undefined ? { teamLeadUid: params.updates.teamLeadUid } : {}),
        ...(params.updates.teamLeadName !== undefined ? { reportingManagerName: params.updates.teamLeadName } : {}),
        ...(params.updates.status
          ? { accountStatus: params.updates.status === 'inactive' ? 'suspended' : 'active' }
          : {}),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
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

  await batch.commit();
  await recordDetailedAuditLog({
    actorRole: params.actorRole,
    actorName: params.actorName,
    action: 'employee_updated',
    targetType: 'hrEmployee',
    targetId: params.employee.id,
    summary: `Updated employee ${params.employee.fullName} (${params.employee.employeeCode})${params.updates.role ? ` — role set to ${params.updates.role}` : ''}.`,
    before: { role: params.employee.role, status: params.employee.status, department: params.employee.department },
    after: {
      role: params.updates.role || params.employee.role,
      status: params.updates.status || params.employee.status,
      department: params.updates.department || params.employee.department,
    },
  });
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

  // 1. Deactivate HR record & suspend login immediately (never delete)
  batch.set(
    doc(db, 'hrEmployees', params.employee.id),
    { status: 'inactive', archived: true, updatedAt: serverTimestamp() },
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

  await batch.commit();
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

  await batch.commit();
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
  const batch = writeBatch(db);
  batch.set(doc(db, 'cmsVersions', verId), {
    versionNumber: nextVer,
    status: params.publish ? 'published' : 'draft',
    savedByName: params.actorName,
    summary: params.summary.trim().slice(0, 200) || (params.publish ? 'Published update' : 'Saved draft'),
    content: params.content,
    createdAt: serverTimestamp(),
  });
  if (params.publish) {
    batch.set(
      doc(db, 'landingContent', 'default'),
      { ...params.content, updatedAt: serverTimestamp() },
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
  await setDoc(
    doc(db, 'companySettings', 'default'),
    {
      ...settings,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  await recordDetailedAuditLog({
    actorRole,
    actorName,
    action: 'company_settings_updated',
    targetType: 'companySettings',
    targetId: 'default',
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
  country: string;
  defaultPortId: string;
  consigneeAddress?: string;
  accountType: 'customer' | 'dealer';
  repUid: string;
  repName: string;
  repEmail: string;
  teamLeadUid?: string;
  actorRole: UserRole;
}): Promise<string> {
  const uid = generateDocumentId('cust');
  const path = `users/${uid}`;
  try {
    await setDoc(doc(db, 'users', uid), {
      uid,
      email: params.email.trim().toLowerCase().slice(0, 120),
      displayName: params.displayName.trim().slice(0, 100),
      role: params.accountType,
      accountStatus: 'active',
      companyName: params.companyName.trim().slice(0, 120),
      country: params.country.trim().slice(0, 80) || 'United Kingdom',
      defaultPortId: params.defaultPortId.trim().slice(0, 64) || 'southampton-uk',
      phone: params.phone.trim().slice(0, 40),
      consigneeAddress: (params.consigneeAddress || '').trim().slice(0, 240),
      assignedRepUid: params.repUid,
      assignedRepName: params.repName.trim().slice(0, 100),
      assignedRepEmail: params.repEmail.trim().toLowerCase().slice(0, 120),
      ...(params.teamLeadUid ? { teamLeadUid: params.teamLeadUid } : {}),
      kycStatus: 'not_submitted',
      savedVehicleIds: [],
      verified: false,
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

// Re-export recordAuditLog for convenience
export { recordAuditLog };
