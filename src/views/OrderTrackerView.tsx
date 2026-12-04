import {
  AlertTriangle,
  Anchor,
  ArrowRight,
  Box,
  CheckCircle2,
  Clock,
  Compass,
  FileCheck2,
  FileText,
  Gavel,
  Gauge,
  Loader2,
  MapPin,
  Navigation,
  PackageCheck,
  PackageSearch,
  Play,
  PlusCircle,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Ship,
  Warehouse,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import trackHeroMaritimeImg from '../assets/images/track_maritime_satellite_hero_1796392706369.jpg';
import { RevealOnScroll } from '../components/ui/DesignSystem';
import { VesselLeafletMap } from '../components/VesselLeafletMap';
import {
  formatMoney,
  MILESTONE_META,
  MILESTONE_ORDER,
  SHIPPING_METHOD_LABELS,
  TRADE_MILESTONE_META,
  TRADE_MILESTONE_ORDER,
} from '../data/ports';
import { subscribeContainers } from '../services/enterpriseService';
import { lookupOrderStatus } from '../services/firestoreService';
import {
  formatNavigationalStatus,
  getVesselFreshness,
  lookupVesselByNumber,
  telemetryToRegisteredVessel,
  type VesselLookupResponse,
  type VesselSearchCandidate,
} from '../services/vesselTrackingService';
import type {
  AisServiceStatusResponse,
  CompanySettings,
  ContainerShipment,
  ExportDocument,
  ExportOrder,
  LiveVesselTelemetry,
  OrderMilestone,
  OrderStatusRecord,
  RegisteredVessel,
  TradeOrderMilestone,
} from '../types/portal';

type TrackingTabMode = 'order' | 'vessel';

interface ResolvedOrderView {
  trackingCode: string;
  orderNumber: string;
  vehicleTitle: string;
  vehicleStockCode: string;
  chassisCode: string;
  destinationPortName: string;
  loadingPort: string;
  shippingMethod: OrderStatusRecord['shippingMethod'];
  quotedCifUsd: number;
  currency: OrderStatusRecord['currency'];
  lockedCurrency?: OrderStatusRecord['lockedCurrency'];
  lockedExchangeRate?: number;
  milestone: string;
  vesselName: string;
  vesselId?: string;
  vesselMmsi?: string;
  vesselImo?: string;
  voyageNumber?: string;
  containerNumber?: string;
  blNumber?: string;
  etdDate?: string;
  etaDate: string;
  courierName?: string;
  courierTrackingNumber?: string;
  publicNote: string;
  orderId?: string;
  isDemo?: boolean;
  demoDocs?: Array<{ key: string; label: string; status: 'released' | 'ready' | 'pending' }>;
}

const QUICK_REAL_VESSELS = [
  { label: 'IMO 9700524 · TRAVIATA', query: '9700524' },
  { label: 'IMO 9684976 · HOEGH TARGET', query: '9684976' },
  { label: 'IMO 9446013 · MORNING LILY', query: '9446013' },
];

const PIPELINE_PREVIEW_PHASES = [
  {
    step: '01',
    title: 'Auction Won',
    detail: 'Purchased under your written Max Bid Ceiling at USS, TAA, or CAA.',
    icon: Gavel,
  },
  {
    step: '02',
    title: 'In Japan Yard',
    detail: 'Received at Yokohama, Nagoya, Kobe, or Osaka export compound.',
    icon: Warehouse,
  },
  {
    step: '03',
    title: 'JEVIC / QISJ Inspection',
    detail: 'Mandatory biosecurity, odometer, and destination compliance checks.',
    icon: ShieldCheck,
  },
  {
    step: '04',
    title: 'Container Loaded',
    detail: 'Secured into 40ft HC container or Ro-Ro car deck with seal # logged.',
    icon: Box,
  },
  {
    step: '05',
    title: 'On the Water (AIS Live)',
    detail: 'Live satellite vessel position, speed in knots, heading, and ETA.',
    icon: Ship,
  },
  {
    step: '06',
    title: 'Port Arrival',
    detail: 'Original Bill of Lading & Export Cert dispatched via DHL Express.',
    icon: PackageCheck,
  },
];

const DEMO_SAMPLE_ORDER: ResolvedOrderView = {
  trackingCode: 'AUZ-2026-DEMO88',
  orderNumber: 'ORD-2026-088',
  vehicleTitle: '2022 Toyota Land Cruiser Prado TX-L (Grade 4.5)',
  vehicleStockCode: 'YOK-4528',
  chassisCode: 'GDJ150-0084921',
  destinationPortName: 'Southampton, United Kingdom',
  loadingPort: 'Yokohama Daikoku Pier, Japan',
  shippingMethod: 'container_40ft',
  quotedCifUsd: 38400,
  currency: 'USD',
  milestone: 'shipped',
  vesselName: 'TRAVIATA',
  vesselImo: '9700524',
  vesselMmsi: '266424000',
  voyageNumber: 'VY-2604E',
  containerNumber: 'MSKU9048217',
  blNumber: 'NYKSJP4829104',
  etdDate: '2026-11-18',
  etaDate: '2026-12-22',
  courierName: 'DHL Express',
  courierTrackingNumber: 'DHL-8841-9204-JP',
  publicNote:
    'Sample Preview Shipment — Container MSKU9048217 loaded aboard M/V TRAVIATA at Yokohama Daikoku Pier. Digital Export Certificate & Bill of Lading are released; live AIS satellite tracking is active.',
  isDemo: true,
  demoDocs: [
    { key: 'auction_sheet', label: 'Auction Sheet', status: 'released' },
    { key: 'export_cert', label: 'Export Certificate', status: 'released' },
    { key: 'inspection_cert', label: 'JEVIC / QISJ Cert', status: 'released' },
    { key: 'bill_of_lading', label: 'Bill of Lading', status: 'released' },
  ],
};

const DEMO_SAMPLE_CONTAINER: ContainerShipment = {
  id: 'demo-container-msku9048217',
  containerNumber: 'MSKU9048217',
  shipmentType: 'container_40ft',
  sealNumber: 'JP-YOK-774920',
  shippingLine: 'Wallenius Wilhelmsen / Maersk Partner',
  vesselName: 'TRAVIATA',
  imoNumber: '9700524',
  mmsiNumber: '266424000',
  voyageNumber: 'VY-2604E',
  loadingPort: 'Yokohama, Japan',
  dischargePort: 'Southampton, UK',
  blNumber: 'NYKSJP4829104',
  etdDate: '2026-11-18',
  etaDate: '2026-12-22',
  shippingCostUsd: 2650,
  clearingAgentName: 'Southampton Maritime Clearance',
  clearingAgentPhone: '+44 23 8000 4120',
  customsStatus: 'submitted',
  stage: 'on_water',
  orderIds: ['AUZ-2026-DEMO88'],
  vehicleIds: ['YOK-4528'],
};

const DEMO_FALLBACK_VESSEL: RegisteredVessel = {
  id: 'demo-vessel-traviata',
  name: 'TRAVIATA',
  mmsi: '266424000',
  imo: '9700524',
  callSign: 'SECD',
  carrier: 'Wallenius Wilhelmsen Ocean',
  voyageNumber: 'VY-2604E',
  originPort: 'Yokohama, Japan',
  destinationPort: 'Southampton, UK',
  aisDestination: 'GB SOU',
  etaManual: '2026-12-22',
  etaReported: '2026-12-22 08:00 UTC',
  latitude: 1.2494,
  longitude: 103.8303,
  speedKnots: 16.4,
  courseDeg: 284.5,
  headingDeg: 285,
  navStatus: 0,
  lastAisUpdateAt: new Date().toISOString(),
  manualLatitude: 1.2494,
  manualLongitude: 103.8303,
  manualStatus: 'Underway via Singapore Strait — Sample Preview',
  manualLocationNote:
    'Live AIS telemetry automatically replaces this preview fix whenever an active coastal or satellite packet arrives for IMO 9700524.',
  manualUpdatedAt: new Date().toISOString(),
  trackingEnabled: true,
};

const CONTAINER_STAGE_LABELS: Record<string, string> = {
  booking: 'Booking Confirmed',
  loading: 'Loading at Japan Yard',
  customs_japan: 'Japan Export Customs',
  on_water: 'On the Water (In Transit)',
  arrived_port: 'Arrived at Destination Port',
  customs_dest: 'Destination Customs Clearance',
  delivered: 'Delivered / Released',
};

interface OrderTrackerViewProps {
  initialCode?: string;
  defaultTab?: TrackingTabMode;
  isAuthenticated?: boolean;
  settings: CompanySettings;
  vessels?: RegisteredVessel[];
  liveAisPositions?: Record<string, LiveVesselTelemetry>;
  aisStatus?: AisServiceStatusResponse | null;
  orders?: ExportOrder[];
  documents?: ExportDocument[];
  canRegisterVessels?: boolean;
  onRefreshPositions?: () => Promise<void>;
  onQuickRegisterVessel?: (vessel: RegisteredVessel) => Promise<void>;
}

export function OrderTrackerView({
  initialCode,
  defaultTab = 'order',
  isAuthenticated = false,
  settings,
  vessels = [],
  liveAisPositions = {},
  aisStatus = null,
  orders = [],
  documents = [],
  canRegisterVessels = false,
  onRefreshPositions,
  onQuickRegisterVessel,
}: OrderTrackerViewProps) {
  const [activeTab, setActiveTab] = useState<TrackingTabMode>(defaultTab);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  // Separate search inputs for each distinct mode
  const [orderQueryInput, setOrderQueryInput] = useState(initialCode || '');
  const [vesselQueryInput, setVesselQueryInput] = useState('');

  // Live Firestore containers (subscribed when signed in)
  const [cloudContainers, setCloudContainers] = useState<ContainerShipment[]>([]);

  // Order tracking state
  const [orderLoading, setOrderLoading] = useState(false);
  const [orderError, setOrderError] = useState('');
  const [orderNotFoundQuery, setOrderNotFoundQuery] = useState('');
  const [resolvedOrder, setResolvedOrder] = useState<ResolvedOrderView | null>(null);

  // Vessel / Container AIS tracking state
  const [vesselLoading, setVesselLoading] = useState(false);
  const [vesselError, setVesselError] = useState('');
  const [vesselNotFoundQuery, setVesselNotFoundQuery] = useState('');
  const [matchedContainer, setMatchedContainer] = useState<ContainerShipment | null>(null);
  const [resolvedMap, setResolvedMap] = useState<Record<string, LiveVesselTelemetry>>({});
  const [candidates, setCandidates] = useState<VesselSearchCandidate[]>([]);
  const [lookupNotice, setLookupNotice] = useState<VesselLookupResponse | null>(null);
  const [selectedVesselId, setSelectedVesselId] = useState<string | null>(null);
  const [demoVesselFallback, setDemoVesselFallback] = useState<RegisteredVessel | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [savingToFleet, setSavingToFleet] = useState(false);

  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);

  useEffect(() => {
    if (!isAuthenticated) {
      setCloudContainers([]);
      return;
    }
    const unsub = subscribeContainers(true, (rows) => {
      setCloudContainers(rows.filter((c) => !c.archived));
    });
    return () => unsub();
  }, [isAuthenticated]);

  // Active non-archived orders & containers
  const activeOrders = useMemo(() => orders.filter((o) => !o.archived), [orders]);
  const activeContainers = useMemo(
    () => cloudContainers.filter((c) => !c.archived),
    [cloudContainers]
  );

  // Merge registered Firestore vessels, server live AIS positions, and session-resolved vessels
  const combinedVessels = useMemo<RegisteredVessel[]>(() => {
    const isTestVessel = (v: { name?: string; imo?: string; mmsi?: string }) => {
      const n = (v.name || '').trim().toLowerCase();
      const imo = (v.imo || '').replace(/\D/g, '');
      const mmsi = (v.mmsi || '').replace(/\D/g, '');
      return n === 'motor gb' || imo === '1256789' || mmsi === '123456789';
    };

    const mergedLiveByMmsi: Record<string, LiveVesselTelemetry> = {
      ...(liveAisPositions || {}),
      ...resolvedMap,
    };

    const enrichedRegistered = vessels
      .filter((v) => !isTestVessel(v))
      .map((v) => {
        const live =
          mergedLiveByMmsi[v.mmsi] ||
          Object.values(mergedLiveByMmsi).find((t) => v.imo && t.imo === v.imo);
        if (!live) return v;
        return {
          ...v,
          name: v.name || live.vesselName,
          imo: v.imo || live.imo,
          callSign: v.callSign || live.callSign,
          originPort: v.originPort || live.lastPort || '',
          latitude: live.latitude ?? v.latitude,
          longitude: live.longitude ?? v.longitude,
          speedKnots: live.speedKnots ?? v.speedKnots,
          courseDeg: live.courseDeg ?? v.courseDeg,
          headingDeg: live.headingDeg ?? v.headingDeg,
          navStatus: live.navStatus ?? v.navStatus,
          aisDestination: live.destination || v.aisDestination,
          etaReported: live.reportedEta || v.etaReported,
          lastAisUpdateAt: live.lastAisUpdateAt || v.lastAisUpdateAt,
        };
      });

    const existingMmsis = new Set(enrichedRegistered.map((v) => v.mmsi).filter(Boolean));
    const existingImos = new Set(enrichedRegistered.map((v) => v.imo).filter(Boolean));
    const extras: RegisteredVessel[] = [];
    const seenExtraKeys = new Set<string>();

    for (const live of Object.values(resolvedMap)) {
      if ((live.mmsi && existingMmsis.has(live.mmsi)) || (live.imo && existingImos.has(live.imo))) {
        continue;
      }
      const key = live.mmsi || live.imo || live.vesselName;
      if (seenExtraKeys.has(key)) continue;
      seenExtraKeys.add(key);
      extras.push(telemetryToRegisteredVessel(live));
    }

    for (const [mmsi, live] of Object.entries(liveAisPositions || {})) {
      if (
        existingMmsis.has(mmsi) ||
        seenExtraKeys.has(mmsi) ||
        isTestVessel({ name: live.vesselName, imo: live.imo, mmsi: live.mmsi || mmsi })
      ) {
        continue;
      }
      seenExtraKeys.add(mmsi);
      extras.push(telemetryToRegisteredVessel(live));
    }

    const base = [...extras, ...enrichedRegistered].filter((v) => !isTestVessel(v));
    if (
      demoVesselFallback &&
      !base.some(
        (v) =>
          v.id === demoVesselFallback.id ||
          (demoVesselFallback.imo && v.imo === demoVesselFallback.imo) ||
          (demoVesselFallback.mmsi && v.mmsi === demoVesselFallback.mmsi)
      )
    ) {
      base.push(demoVesselFallback);
    }
    return base;
  }, [vessels, liveAisPositions, resolvedMap, demoVesselFallback]);

  const activeVessel = useMemo<RegisteredVessel | null>(() => {
    if (!selectedVesselId) return null;
    return combinedVessels.find((v) => v.id === selectedVesselId) || null;
  }, [combinedVessels, selectedVesselId]);

  const activeTelemetry = useMemo<LiveVesselTelemetry | null>(() => {
    if (!activeVessel) return null;
    return (
      resolvedMap[activeVessel.mmsi] ||
      liveAisPositions[activeVessel.mmsi] ||
      Object.values(resolvedMap).find((t) => activeVessel.imo && t.imo === activeVessel.imo) ||
      null
    );
  }, [activeVessel, resolvedMap, liveAisPositions]);

  const activeFreshness = activeVessel ? getVesselFreshness(activeVessel) : null;

  const selectVesselForTelemetry = useCallback(
    (telemetry: LiveVesselTelemetry) => {
      const key = telemetry.mmsi || telemetry.imo || telemetry.vesselName;
      setResolvedMap((prev) => ({
        [key]: telemetry,
        ...prev,
      }));
      const registeredMatch = vessels.find(
        (v) =>
          (telemetry.mmsi && v.mmsi === telemetry.mmsi) ||
          (telemetry.imo && v.imo === telemetry.imo)
      );
      const nextId = registeredMatch
        ? registeredMatch.id
        : telemetryToRegisteredVessel(telemetry).id;
      setSelectedVesselId(nextId);
    },
    [vessels]
  );

  // =========================================================================
  // TAB 1: ORDER & VEHICLE TRACKING LOOKUP
  // =========================================================================
  const runOrderLookup = useCallback(
    async (raw: string) => {
      const trimmed = raw.trim();
      if (trimmed.length < 2) {
        setOrderError(
          'Enter an Export Order Code (e.g. AUZ-2026-XXXXXX) or Chassis / VIN number.'
        );
        return;
      }

      const normalized = trimmed.toUpperCase();
      setOrderLoading(true);
      setOrderError('');
      setOrderNotFoundQuery('');

      try {
        // Support instant Demo sample code if entered manually
        if (
          normalized === DEMO_SAMPLE_ORDER.trackingCode ||
          normalized === DEMO_SAMPLE_ORDER.orderNumber ||
          normalized === DEMO_SAMPLE_ORDER.chassisCode
        ) {
          setResolvedOrder(DEMO_SAMPLE_ORDER);
          return;
        }

        // 1. Check live Firestore orders (matches Order ID, Tracking Code, Chassis/VIN, Stock Code, BL #)
        const localMatch = activeOrders.find((o) => {
          const code = (o.trackingCode || '').toUpperCase();
          const num = (o.orderNumber || '').toUpperCase();
          const id = (o.id || '').toUpperCase();
          const chassis = (o.chassisCode || '').toUpperCase();
          const stock = (o.vehicleStockCode || '').toUpperCase();
          const bl = (o.blNumber || '').toUpperCase();
          return (
            code === normalized ||
            num === normalized ||
            id === normalized ||
            (chassis && (chassis === normalized || chassis.includes(normalized))) ||
            stock === normalized ||
            (bl && bl === normalized)
          );
        });

        if (localMatch) {
          const linkedCont = activeContainers.find(
            (c) =>
              (localMatch.containerId && c.id === localMatch.containerId) ||
              (localMatch.containerNumber &&
                c.containerNumber.toUpperCase() === localMatch.containerNumber.toUpperCase()) ||
              c.orderIds.includes(localMatch.id)
          );
          const linkedVessel = combinedVessels.find(
            (v) =>
              (localMatch.vesselId && v.id === localMatch.vesselId) ||
              (localMatch.vesselMmsi && v.mmsi === localMatch.vesselMmsi) ||
              (localMatch.vesselName &&
                v.name.toLowerCase() === localMatch.vesselName.toLowerCase())
          );

          setResolvedOrder({
            orderId: localMatch.id,
            trackingCode: localMatch.trackingCode,
            orderNumber: localMatch.orderNumber,
            vehicleTitle: localMatch.vehicleTitle,
            vehicleStockCode: localMatch.vehicleStockCode,
            chassisCode: localMatch.chassisCode || localMatch.vehicleStockCode,
            destinationPortName: localMatch.destinationPortName,
            loadingPort: linkedCont?.loadingPort || linkedVessel?.originPort || 'Yokohama, Japan',
            shippingMethod: localMatch.shippingMethod,
            quotedCifUsd: localMatch.totalCifUsd,
            currency: localMatch.currency,
            lockedCurrency: localMatch.lockedCurrency,
            lockedExchangeRate: localMatch.lockedExchangeRate,
            milestone: localMatch.milestone,
            vesselName: localMatch.vesselName || linkedCont?.vesselName || '',
            vesselId: localMatch.vesselId || linkedVessel?.id,
            vesselMmsi: localMatch.vesselMmsi || linkedCont?.mmsiNumber || linkedVessel?.mmsi,
            vesselImo: linkedCont?.imoNumber || linkedVessel?.imo,
            voyageNumber: localMatch.voyageNumber || linkedCont?.voyageNumber,
            containerNumber: localMatch.containerNumber || linkedCont?.containerNumber,
            blNumber: localMatch.blNumber || linkedCont?.blNumber,
            etdDate: localMatch.etdDate || linkedCont?.etdDate,
            etaDate: localMatch.etaDate || linkedCont?.etaDate || '',
            courierName: localMatch.courierName || linkedCont?.courierName,
            courierTrackingNumber:
              localMatch.courierTrackingNumber || linkedCont?.courierTrackingNumber,
            publicNote: `Vessel ${localMatch.vesselName || linkedCont?.vesselName || 'Pending Allocation'}${
              localMatch.voyageNumber ? ` (${localMatch.voyageNumber})` : ''
            } — ETD ${localMatch.etdDate || linkedCont?.etdDate || 'TBD'}, Est. ETA ${
              localMatch.etaDate || linkedCont?.etaDate || 'TBD'
            }.`,
          });
          return;
        }

        // 2. Check Public Firestore orderStatus/{trackingCode}
        let foundPublic: OrderStatusRecord | null = null;
        if (/^AUZ-[A-Z0-9-]+$/.test(normalized)) {
          try {
            foundPublic = await lookupOrderStatus(normalized);
          } catch {
            foundPublic = null;
          }
        }

        if (foundPublic) {
          const linkedVessel = combinedVessels.find(
            (v) =>
              (foundPublic!.vesselId && v.id === foundPublic!.vesselId) ||
              (foundPublic!.vesselMmsi && v.mmsi === foundPublic!.vesselMmsi) ||
              (foundPublic!.vesselName &&
                v.name.toLowerCase() === foundPublic!.vesselName.toLowerCase())
          );

          setResolvedOrder({
            trackingCode: foundPublic.trackingCode,
            orderNumber: foundPublic.trackingCode,
            vehicleTitle: foundPublic.vehicleTitle,
            vehicleStockCode: foundPublic.vehicleStockCode,
            chassisCode: foundPublic.vehicleStockCode,
            destinationPortName: foundPublic.destinationPortName,
            loadingPort: linkedVessel?.originPort || 'Yokohama, Japan',
            shippingMethod: foundPublic.shippingMethod,
            quotedCifUsd: foundPublic.quotedCifUsd,
            currency: foundPublic.currency,
            lockedCurrency: foundPublic.lockedCurrency,
            lockedExchangeRate: foundPublic.lockedExchangeRate,
            milestone: foundPublic.milestone,
            vesselName: foundPublic.vesselName,
            vesselId: foundPublic.vesselId || linkedVessel?.id,
            vesselMmsi: foundPublic.vesselMmsi || linkedVessel?.mmsi,
            vesselImo: linkedVessel?.imo,
            etaDate: foundPublic.etaDate,
            publicNote: foundPublic.publicNote,
          });
          return;
        }

        setResolvedOrder(null);
        setOrderNotFoundQuery(trimmed);
      } catch {
        setOrderError('Unable to reach the order tracking database right now. Please try again.');
      } finally {
        setOrderLoading(false);
      }
    },
    [activeContainers, activeOrders, combinedVessels]
  );

  // =========================================================================
  // TAB 2: LIVE VESSEL & CONTAINER AIS LOOKUP
  // =========================================================================
  const runVesselAndContainerLookup = useCallback(
    async (
      raw: string,
      opts?: {
        bypassCache?: boolean;
        preloadedContainer?: ContainerShipment | null;
        allowDemoFallback?: boolean;
      }
    ) => {
      const trimmed = raw.trim();
      if (trimmed.length < 2) {
        setVesselError(
          'Enter a Vessel Name, 7-digit IMO, 9-digit MMSI, Container # (e.g. MSKU...), or Bill of Lading.'
        );
        return;
      }

      const normalized = trimmed.toUpperCase();
      setVesselLoading(true);
      setVesselError('');
      setVesselNotFoundQuery('');
      setLookupNotice(null);
      setCandidates([]);
      setDemoVesselFallback(null);

      try {
        // Check if query matches Demo Container / BL
        const isDemoVesselQuery =
          normalized === DEMO_SAMPLE_CONTAINER.containerNumber ||
          normalized === DEMO_SAMPLE_CONTAINER.blNumber ||
          normalized === DEMO_SAMPLE_CONTAINER.imoNumber ||
          normalized === DEMO_SAMPLE_CONTAINER.mmsiNumber ||
          normalized === DEMO_SAMPLE_CONTAINER.vesselName;

        // 1. Match active Firestore containers (Container #, BL #, Vessel Name, IMO, MMSI)
        let containerMatch: ContainerShipment | null = opts?.preloadedContainer || null;
        if (!containerMatch) {
          containerMatch =
            activeContainers.find(
              (c) =>
                c.containerNumber.toUpperCase() === normalized ||
                (c.blNumber && c.blNumber.toUpperCase() === normalized) ||
                (c.imoNumber && c.imoNumber.replace(/\D/g, '') === normalized.replace(/\D/g, '')) ||
                (c.mmsiNumber &&
                  c.mmsiNumber.replace(/\D/g, '') === normalized.replace(/\D/g, '')) ||
                (c.vesselName && c.vesselName.toUpperCase() === normalized)
            ) || null;
        }
        if (!containerMatch && isDemoVesselQuery && opts?.allowDemoFallback) {
          containerMatch = DEMO_SAMPLE_CONTAINER;
        }
        setMatchedContainer(containerMatch);

        // Determine the best ship identifier to resolve via Firestore vessels + AISStream
        const shipLookupKey = (
          containerMatch?.mmsiNumber ||
          containerMatch?.imoNumber ||
          containerMatch?.vesselName ||
          trimmed
        ).trim();
        const shipDigits = shipLookupKey.replace(/\D/g, '');

        // 2. Check existing registered Firestore / live AIS vessels first
        const existingVessel = combinedVessels.find((v) => {
          const vName = (v.name || '').toUpperCase();
          const vImo = (v.imo || '').replace(/\D/g, '');
          const vMmsi = (v.mmsi || '').replace(/\D/g, '');
          const vCall = (v.callSign || '').toUpperCase();
          return (
            vName === shipLookupKey.toUpperCase() ||
            vName.includes(shipLookupKey.toUpperCase()) ||
            (shipDigits.length >= 7 && (vImo === shipDigits || vMmsi === shipDigits)) ||
            (vCall && vCall === shipLookupKey.toUpperCase())
          );
        });

        if (existingVessel && !opts?.bypassCache) {
          setSelectedVesselId(existingVessel.id);
        }

        // 3. Query live AISStream server endpoint
        let aisResolved = false;
        if (shipLookupKey.length >= 3 && !/pending|tbd/i.test(shipLookupKey)) {
          try {
            const res = await lookupVesselByNumber(shipLookupKey, Boolean(opts?.bypassCache));
            setCandidates(res.candidates || []);
            setLookupNotice(res);
            if (res.ok && res.vessel) {
              selectVesselForTelemetry(res.vessel);
              aisResolved = true;
              if (onRefreshPositions) {
                void onRefreshPositions();
              }
            }
          } catch {
            // Non-fatal: fall through to registered vessel or demo fallback
          }
        }

        if (aisResolved || existingVessel) {
          setVesselNotFoundQuery('');
          return;
        }

        // If container matched in Firestore without live AIS packet yet, synthesize a map anchor vessel card
        if (containerMatch) {
          const synthetic: RegisteredVessel = {
            id: `container-vessel-${containerMatch.id}`,
            name: containerMatch.vesselName || `Container ${containerMatch.containerNumber}`,
            mmsi: containerMatch.mmsiNumber || '',
            imo: containerMatch.imoNumber || '',
            callSign: '',
            carrier: containerMatch.shippingLine || 'Ocean Carrier',
            voyageNumber: containerMatch.voyageNumber || '',
            originPort: containerMatch.loadingPort || 'Yokohama, Japan',
            destinationPort: containerMatch.dischargePort || 'Destination Port',
            aisDestination: containerMatch.dischargePort || '',
            etaManual: containerMatch.etaDate || '',
            etaReported: containerMatch.etaDate || '',
            latitude: null,
            longitude: null,
            speedKnots: null,
            courseDeg: null,
            headingDeg: null,
            navStatus: null,
            lastAisUpdateAt: '',
            manualLatitude: 35.4437,
            manualLongitude: 139.638,
            manualStatus: CONTAINER_STAGE_LABELS[containerMatch.stage] || containerMatch.stage,
            manualLocationNote: `Tracked via Firestore Logistics Container ${containerMatch.containerNumber}. Live AIS packet will update automatically when vessel is within receiver range.`,
            manualUpdatedAt: '',
            trackingEnabled: true,
          };
          setDemoVesselFallback(synthetic);
          setSelectedVesselId(synthetic.id);
          setVesselNotFoundQuery('');
          return;
        }

        // Demo preview guaranteed fallback if AISStream has no live packet right now
        if (opts?.allowDemoFallback || isDemoVesselQuery) {
          setMatchedContainer(DEMO_SAMPLE_CONTAINER);
          setDemoVesselFallback(DEMO_FALLBACK_VESSEL);
          setSelectedVesselId(DEMO_FALLBACK_VESSEL.id);
          setVesselNotFoundQuery('');
          return;
        }

        setSelectedVesselId(null);
        setVesselNotFoundQuery(trimmed);
      } catch {
        setVesselError('Unable to reach Live Vessel & Container AIS telemetry right now.');
      } finally {
        setVesselLoading(false);
      }
    },
    [activeContainers, combinedVessels, onRefreshPositions, selectVesselForTelemetry]
  );

  // Auto-run initialCode passed via URL or navigation
  useEffect(() => {
    if (!initialCode) return;
    const cleaned = initialCode.trim();
    const looksLikeVesselNumber =
      /^(?:IMO|MMSI)\b/i.test(cleaned) || /^\d{7}$/.test(cleaned) || /^\d{9}$/.test(cleaned);
    if (defaultTab === 'vessel' || looksLikeVesselNumber) {
      setActiveTab('vessel');
      setVesselQueryInput(cleaned);
      void runVesselAndContainerLookup(cleaned);
    } else {
      setActiveTab('order');
      setOrderQueryInput(cleaned);
      void runOrderLookup(cleaned);
    }
  }, [initialCode]);

  // Cross-link: Jump smoothly from Tab 1 (Order) to Tab 2 (Live AIS Map) pre-loaded with assigned ship/container
  const handleJumpToLiveVesselMap = () => {
    if (!resolvedOrder) return;
    const targetQuery =
      resolvedOrder.vesselImo ||
      resolvedOrder.vesselMmsi ||
      resolvedOrder.vesselName ||
      resolvedOrder.containerNumber ||
      resolvedOrder.blNumber ||
      '';
    if (!targetQuery) return;

    const linkedCont = resolvedOrder.isDemo
      ? DEMO_SAMPLE_CONTAINER
      : activeContainers.find(
          (c) =>
            (resolvedOrder.containerNumber &&
              c.containerNumber.toUpperCase() === resolvedOrder.containerNumber.toUpperCase()) ||
            (resolvedOrder.orderId && c.orderIds.includes(resolvedOrder.orderId))
        ) || null;

    setActiveTab('vessel');
    setVesselQueryInput(resolvedOrder.vesselName || targetQuery);
    void runVesselAndContainerLookup(targetQuery, {
      preloadedContainer: linkedCont,
      allowDemoFallback: Boolean(resolvedOrder.isDemo),
    });

    const el = document.getElementById('tracking-console');
    if (el) {
      const top = el.getBoundingClientRect().top + window.scrollY - 88;
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    }
  };

  // One-click Preview Sample Shipment (works from either tab!)
  const handlePreviewSampleShipment = () => {
    if (activeTab === 'vessel') {
      setVesselQueryInput(DEMO_SAMPLE_CONTAINER.containerNumber);
      void runVesselAndContainerLookup(DEMO_SAMPLE_CONTAINER.imoNumber, {
        preloadedContainer: DEMO_SAMPLE_CONTAINER,
        allowDemoFallback: true,
      });
    } else {
      setOrderQueryInput(DEMO_SAMPLE_ORDER.trackingCode);
      setOrderError('');
      setOrderNotFoundQuery('');
      setResolvedOrder(DEMO_SAMPLE_ORDER);
    }
  };

  const handleRefreshLiveVessel = async () => {
    setRefreshing(true);
    try {
      if (onRefreshPositions) {
        await onRefreshPositions();
      }
      if (activeVessel) {
        const target = activeVessel.mmsi || activeVessel.imo || activeVessel.name;
        if (target) {
          await runVesselAndContainerLookup(target, {
            bypassCache: true,
            preloadedContainer: matchedContainer,
            allowDemoFallback: activeVessel.id === DEMO_FALLBACK_VESSEL.id,
          });
        }
      }
    } finally {
      setRefreshing(false);
    }
  };

  // Compute Document Release Status strip for the resolved order
  const orderDocumentStatus = useMemo(() => {
    if (!resolvedOrder) return [];
    if (resolvedOrder.demoDocs) return resolvedOrder.demoDocs;

    const matchedDocs = documents.filter((d) => {
      if (d.archived) return false;
      const byOrderId = resolvedOrder.orderId && d.orderId === resolvedOrder.orderId;
      const byOrderNum =
        d.orderNumber &&
        (d.orderNumber.toUpperCase() === resolvedOrder.orderNumber.toUpperCase() ||
          d.orderNumber.toUpperCase() === resolvedOrder.trackingCode.toUpperCase());
      const byChassis =
        resolvedOrder.chassisCode &&
        d.chassisCode &&
        d.chassisCode.toUpperCase() === resolvedOrder.chassisCode.toUpperCase();
      const byContainer =
        resolvedOrder.containerNumber &&
        d.containerNumber &&
        d.containerNumber.toUpperCase() === resolvedOrder.containerNumber.toUpperCase();
      return Boolean(byOrderId || byOrderNum || byChassis || byContainer);
    });

    const slots: Array<{ key: string; label: string; types: string[] }> = [
      { key: 'auction_sheet', label: 'Auction Sheet', types: ['auction_sheet'] },
      {
        key: 'export_cert',
        label: 'Export Certificate',
        types: ['export_certificate', 'deregistration_cert', 'english_translation'],
      },
      {
        key: 'inspection_cert',
        label: 'JEVIC / QISJ Cert',
        types: ['inspection_certificate', 'jevic_certificate'],
      },
      { key: 'bill_of_lading', label: 'Bill of Lading', types: ['bill_of_lading'] },
    ];

    const milestoneIdx = TRADE_MILESTONE_ORDER.indexOf(
      resolvedOrder.milestone as TradeOrderMilestone
    );

    return slots.map((slot) => {
      const found = matchedDocs.find((d) => slot.types.includes(d.docType));
      if (found) {
        return {
          key: slot.key,
          label: slot.label,
          status: (found.isCustomerVisible ? 'released' : 'ready') as
            | 'released'
            | 'ready'
            | 'pending',
        };
      }
      // Fallback milestone inference for public orderStatus records without private doc docs loaded
      const inferredReleased =
        (slot.key === 'auction_sheet' && milestoneIdx >= 5) ||
        (slot.key === 'export_cert' && milestoneIdx >= 9) ||
        (slot.key === 'inspection_cert' && milestoneIdx >= 9) ||
        (slot.key === 'bill_of_lading' && milestoneIdx >= 11);
      return {
        key: slot.key,
        label: slot.label,
        status: (inferredReleased ? 'released' : 'pending') as 'released' | 'ready' | 'pending',
      };
    });
  }, [documents, resolvedOrder]);

  const isTradeMilestone =
    resolvedOrder !== null &&
    TRADE_MILESTONE_ORDER.includes(resolvedOrder.milestone as TradeOrderMilestone);

  const activeTradeIdx = isTradeMilestone
    ? TRADE_MILESTONE_ORDER.indexOf(resolvedOrder!.milestone as TradeOrderMilestone)
    : -1;

  const activeLegacyIdx =
    resolvedOrder && !isTradeMilestone
      ? MILESTONE_ORDER.indexOf(resolvedOrder.milestone as OrderMilestone)
      : -1;

  const recordRates = useMemo(() => {
    if (
      resolvedOrder &&
      resolvedOrder.lockedCurrency &&
      resolvedOrder.lockedCurrency !== 'USD' &&
      typeof resolvedOrder.lockedExchangeRate === 'number' &&
      resolvedOrder.lockedExchangeRate > 0
    ) {
      return {
        ...settings.exchangeRates,
        [resolvedOrder.lockedCurrency]: resolvedOrder.lockedExchangeRate,
      };
    }
    return settings.exchangeRates;
  }, [resolvedOrder, settings.exchangeRates]);

  const orderHasAssignedVessel = Boolean(
    resolvedOrder &&
      ((resolvedOrder.vesselName && !/pending|tbd/i.test(resolvedOrder.vesselName)) ||
        resolvedOrder.vesselMmsi ||
        resolvedOrder.vesselImo ||
        resolvedOrder.containerNumber)
  );

  const showEmptyPreview =
    activeTab === 'order'
      ? !orderLoading && !resolvedOrder && !orderNotFoundQuery && !orderError
      : !vesselLoading && !activeVessel && !vesselNotFoundQuery && !vesselError;

  return (
    <div className="bg-[#F7F8FA] text-[#111827] pb-20">
      {/* ===================================================================== */}
      {/* MARITIME HERO BANNER (CONTAINER SHIP & SATELLITE OCEAN BACKDROP)      */}
      {/* ===================================================================== */}
      <section className="relative overflow-hidden bg-[#0B1426] text-white border-b border-white/10">
        {!heroImgFailed && (
          <img
            src={trackHeroMaritimeImg}
            alt="Container ship and Ro-Ro car carrier navigating open Pacific waters under satellite horizon"
            referrerPolicy="no-referrer"
            onError={() => setHeroImgFailed(true)}
            className="absolute inset-0 h-full w-full object-cover object-center scale-[1.01]"
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(to right, rgba(11, 20, 38, 0.92), rgba(11, 20, 38, 0.78))',
          }}
          aria-hidden="true"
        />

        <div className="relative z-10 auzio-container py-14 sm:py-20">
          <RevealOnScroll className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="max-w-3xl space-y-4">
              {/* Live AIS Telemetry Pulse Badge */}
              <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/15 backdrop-blur-xs text-[12px] font-semibold text-white">
                <span className="relative flex h-2.5 w-2.5 shrink-0">
                  <span
                    className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                      aisStatus?.connected !== false ? 'bg-[#4ADE80]' : 'bg-[#FBBF24]'
                    }`}
                  />
                  <span
                    className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                      aisStatus?.connected !== false ? 'bg-[#22C55E]' : 'bg-[#F59E0B]'
                    }`}
                  />
                </span>
                <span>Global AIS Telemetry Connected</span>
              </div>

              <h1 className="auzio-display text-white">Track Your Shipment</h1>
              <p className="text-[16px] sm:text-[17px] text-[#E2E8F0] leading-relaxed max-w-2xl">
                Monitor your vehicle across all 14 Japanese export milestones or inspect live
                vessel &amp; container AIS satellite telemetry—speed, heading, port of loading, and
                destination ETA—from one unified maritime console.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={handlePreviewSampleShipment}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[10px] bg-white/10 hover:bg-white/20 border border-white/20 text-[13px] font-semibold text-white backdrop-blur-xs cursor-pointer transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-4 h-4 text-[#F87171]" strokeWidth={2} />
                <span>Preview Sample Shipment</span>
              </button>
              {activeTab === 'vessel' && activeVessel && (
                <button
                  type="button"
                  onClick={() => void handleRefreshLiveVessel()}
                  disabled={refreshing}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[10px] bg-[#C8102E] hover:bg-[#A50D26] text-[13px] font-semibold text-white cursor-pointer transition-colors whitespace-nowrap shrink-0"
                >
                  <RefreshCw
                    className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`}
                    strokeWidth={1.75}
                  />
                  <span>Refresh Live Position</span>
                </button>
              )}
            </div>
          </RevealOnScroll>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* UNIFIED DUAL-TAB TRACKING CONSOLE                                     */}
      {/* ===================================================================== */}
      <div id="tracking-console" className="auzio-container -mt-7 relative z-20 space-y-8">
        <RevealOnScroll>
          <div className="rounded-2xl bg-white border border-[#E2E8F0] shadow-[0_14px_34px_-14px_rgba(11,27,51,0.16)] overflow-hidden">
            {/* Prominent Segmented Dual-Tab Switcher */}
            <div
              role="tablist"
              aria-label="Shipment Tracking Mode"
              className="grid grid-cols-1 sm:grid-cols-2 bg-[#F8FAFC] border-b border-[#E2E8F0] p-2 gap-2"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'order'}
                onClick={() => setActiveTab('order')}
                className={`flex items-center justify-center sm:justify-start gap-3 px-5 py-3.5 rounded-xl text-left transition-all cursor-pointer ${
                  activeTab === 'order'
                    ? 'bg-[#0B1B33] text-white shadow-sm'
                    : 'bg-white text-[#475569] border border-[#E2E8F0] hover:border-[#CBD5E1] hover:text-[#0F172A]'
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    activeTab === 'order'
                      ? 'bg-[#C8102E] text-white'
                      : 'bg-[#F1F5F9] text-[#0B1B33]'
                  }`}
                >
                  <PackageSearch className="w-5 h-5" strokeWidth={1.75} />
                </div>
                <div className="min-w-0">
                  <div className="text-[14px] font-bold leading-tight whitespace-nowrap">
                    Order &amp; Vehicle Tracking
                  </div>
                  <div
                    className={`text-[12px] mt-0.5 truncate ${
                      activeTab === 'order' ? 'text-[#CBD5E1]' : 'text-[#64748B]'
                    }`}
                  >
                    14-stage export milestones, vehicle &amp; document release
                  </div>
                </div>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'vessel'}
                onClick={() => setActiveTab('vessel')}
                className={`flex items-center justify-center sm:justify-start gap-3 px-5 py-3.5 rounded-xl text-left transition-all cursor-pointer ${
                  activeTab === 'vessel'
                    ? 'bg-[#0B1B33] text-white shadow-sm'
                    : 'bg-white text-[#475569] border border-[#E2E8F0] hover:border-[#CBD5E1] hover:text-[#0F172A]'
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    activeTab === 'vessel'
                      ? 'bg-[#C8102E] text-white'
                      : 'bg-[#F1F5F9] text-[#0B1B33]'
                  }`}
                >
                  <Ship className="w-5 h-5" strokeWidth={1.75} />
                </div>
                <div className="min-w-0">
                  <div className="text-[14px] font-bold leading-tight whitespace-nowrap">
                    Live Vessel &amp; Container AIS
                  </div>
                  <div
                    className={`text-[12px] mt-0.5 truncate ${
                      activeTab === 'vessel' ? 'text-[#CBD5E1]' : 'text-[#64748B]'
                    }`}
                  >
                    Live satellite map, knots, heading, containers &amp; ETA
                  </div>
                </div>
              </button>
            </div>

            {/* Active Tab Search Form */}
            <div className="p-6 sm:p-7 space-y-4">
              {activeTab === 'order' ? (
                <>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void runOrderLookup(orderQueryInput);
                    }}
                    className="flex flex-col sm:flex-row gap-3"
                  >
                    <div className="relative flex-1">
                      <Search
                        className="w-5 h-5 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        strokeWidth={1.75}
                      />
                      <input
                        type="text"
                        maxLength={60}
                        value={orderQueryInput}
                        onChange={(e) => setOrderQueryInput(e.target.value)}
                        placeholder="Enter Export Order Code (e.g. AUZ-2026-XXXXXX) or Chassis / VIN..."
                        className="w-full h-[46px] pl-11 pr-4 text-[14px] tabular-nums bg-[#F8FAFC] border border-[#CBD5E1] rounded-[10px] text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/20"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={orderLoading || orderQueryInput.trim().length < 2}
                      className="auzio-btn auzio-btn-primary h-[46px] px-6 shrink-0 whitespace-nowrap"
                    >
                      {orderLoading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.75} />
                          <span>Locating Order...</span>
                        </>
                      ) : (
                        <>
                          <PackageSearch className="w-4 h-4" strokeWidth={1.75} />
                          <span>Track Order</span>
                        </>
                      )}
                    </button>
                  </form>

                  {orderError && (
                    <div className="p-3 rounded-[10px] text-[13px] border bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]">
                      {orderError}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void runVesselAndContainerLookup(vesselQueryInput);
                    }}
                    className="flex flex-col sm:flex-row gap-3"
                  >
                    <div className="relative flex-1">
                      <Ship
                        className="w-5 h-5 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        strokeWidth={1.75}
                      />
                      <input
                        type="text"
                        maxLength={60}
                        value={vesselQueryInput}
                        onChange={(e) => setVesselQueryInput(e.target.value)}
                        placeholder="Enter Vessel Name, IMO / MMSI, Container # (e.g. MSKU...), or Bill of Lading..."
                        className="w-full h-[46px] pl-11 pr-4 text-[14px] tabular-nums bg-[#F8FAFC] border border-[#CBD5E1] rounded-[10px] text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/20"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={vesselLoading || vesselQueryInput.trim().length < 2}
                      className="auzio-btn auzio-btn-primary h-[46px] px-6 shrink-0 whitespace-nowrap"
                    >
                      {vesselLoading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.75} />
                          <span>Querying AIS...</span>
                        </>
                      ) : (
                        <>
                          <Radio className="w-4 h-4" strokeWidth={1.75} />
                          <span>Track Vessel / Container</span>
                        </>
                      )}
                    </button>
                  </form>

                  {/* Quick Live Vessel & Active Container Shortcuts */}
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-[12px]">
                    <span className="font-semibold text-[#64748B] mr-1">Quick AIS Lookup:</span>
                    {QUICK_REAL_VESSELS.map((item) => (
                      <button
                        key={item.query}
                        type="button"
                        onClick={() => {
                          setVesselQueryInput(item.query);
                          void runVesselAndContainerLookup(item.query);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#F8FAFC] hover:bg-[#0B1B33] hover:text-white border border-[#E2E8F0] text-[#334155] font-medium tabular-nums cursor-pointer transition-colors whitespace-nowrap"
                      >
                        {item.label}
                      </button>
                    ))}
                    {activeContainers.slice(0, 2).map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setVesselQueryInput(c.containerNumber);
                          void runVesselAndContainerLookup(c.containerNumber, {
                            preloadedContainer: c,
                          });
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#FEF2F2] hover:bg-[#C8102E] hover:text-white border border-[#FECACA] text-[#C8102E] font-semibold tabular-nums cursor-pointer transition-colors whitespace-nowrap"
                      >
                        Container {c.containerNumber}
                      </button>
                    ))}
                  </div>

                  {vesselError && (
                    <div className="p-3 rounded-[10px] text-[13px] border bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]">
                      {vesselError}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </RevealOnScroll>

        {/* =================================================================== */}
        {/* INTERACTIVE 14-STAGE EXPORT PIPELINE PREVIEW & TRY DEMO STATE       */}
        {/* =================================================================== */}
        {showEmptyPreview && (
          <RevealOnScroll delayMs={80}>
            <div className="rounded-2xl bg-white border border-[#E2E8F0] shadow-xs overflow-hidden">
              <div className="p-6 sm:p-8 border-b border-[#E2E8F0] flex flex-col md:flex-row md:items-center justify-between gap-5">
                <div className="space-y-1.5 max-w-2xl">
                  <div className="auzio-eyebrow">End-to-End Export Visibility</div>
                  <h2 className="text-[22px] font-bold text-[#0F172A] tracking-tight">
                    14-Stage Japan-to-Port Export Pipeline
                  </h2>
                  <p className="text-[14px] text-[#64748B] leading-relaxed">
                    Every Auzio Traders shipment is tracked from Japanese auction hammer to
                    destination discharge—combining yard inspection status, original document
                    releases, and live AIS vessel telemetry.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={handlePreviewSampleShipment}
                    className="auzio-btn auzio-btn-primary whitespace-nowrap shrink-0"
                  >
                    <Play className="w-4 h-4" strokeWidth={2} />
                    <span>Preview Sample Shipment</span>
                  </button>
                </div>
              </div>

              {/* Visual 6-Phase Milestone Journey Strip */}
              <div className="p-6 sm:p-8 bg-[#F8FAFC]/70">
                <div className="relative">
                  <div
                    className="hidden lg:block absolute top-6 left-10 right-10 h-[2px] bg-gradient-to-r from-[#0B1B33] via-[#C8102E] to-[#16A34A] opacity-30"
                    aria-hidden="true"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 relative z-10">
                    {PIPELINE_PREVIEW_PHASES.map((phase, idx) => {
                      const Icon = phase.icon;
                      return (
                        <RevealOnScroll
                          key={phase.step}
                          delayMs={Math.min(idx * 55, 300)}
                          className="h-full"
                        >
                          <div className="h-full rounded-xl bg-white border border-[#E2E8F0] p-4 flex flex-col gap-3 hover:border-[#C8102E]/50 hover:-translate-y-0.5 transition-all duration-200 shadow-2xs">
                            <div className="flex items-center justify-between gap-2">
                              <div className="w-10 h-10 rounded-lg bg-[#0B1B33] text-white flex items-center justify-center shrink-0">
                                <Icon className="w-5 h-5" strokeWidth={1.75} />
                              </div>
                              <span className="tabular-nums text-[12px] font-bold text-[#C8102E]">
                                {phase.step}
                              </span>
                            </div>
                            <div>
                              <h3 className="text-[14px] font-bold text-[#0F172A] leading-snug">
                                {phase.title}
                              </h3>
                              <p className="text-[12px] text-[#64748B] mt-1 leading-relaxed">
                                {phase.detail}
                              </p>
                            </div>
                          </div>
                        </RevealOnScroll>
                      );
                    })}
                  </div>
                </div>

                <div className="mt-6 pt-5 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3 text-[13px] text-[#64748B]">
                  <span>
                    Buyer privacy protected: live order &amp; chassis records display only when you
                    enter a valid code above.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab(activeTab === 'order' ? 'vessel' : 'order');
                    }}
                    className="inline-flex items-center gap-1.5 font-semibold text-[#C8102E] hover:text-[#A50D26] cursor-pointer whitespace-nowrap"
                  >
                    <span>
                      {activeTab === 'order'
                        ? 'Or switch to Live Vessel & Container AIS'
                        : 'Or switch to Order & Vehicle Tracking'}
                    </span>
                    <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            </div>
          </RevealOnScroll>
        )}

        {/* =================================================================== */}
        {/* TAB 1 RESULTS: ORDER & VEHICLE TRACKING                             */}
        {/* =================================================================== */}
        {activeTab === 'order' && !orderLoading && orderNotFoundQuery && !resolvedOrder && (
          <RevealOnScroll>
            <div className="rounded-2xl bg-white border border-[#E2E8F0] p-8 text-center space-y-3 shadow-xs">
              <div className="w-14 h-14 rounded-full bg-[#F1F5F9] text-[#64748B] flex items-center justify-center mx-auto">
                <PackageSearch className="w-6 h-6" strokeWidth={1.75} />
              </div>
              <h2 className="text-[18px] font-bold text-[#0F172A]">
                No export order found for &ldquo;{orderNotFoundQuery}&rdquo;
              </h2>
              <p className="text-[14px] text-[#64748B] max-w-md mx-auto">
                Double-check your{' '}
                <span className="tabular-nums font-semibold text-[#0F172A]">AUZ-2026-XXXXXX</span>{' '}
                code or Chassis/VIN, try our one-click sample shipment, or contact{' '}
                <a
                  href={`mailto:${settings.supportEmail}`}
                  className="text-[#C8102E] hover:text-[#A50D26] font-semibold"
                >
                  {settings.supportEmail}
                </a>
                .
              </p>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={handlePreviewSampleShipment}
                  className="auzio-btn auzio-btn-primary text-[13px]"
                >
                  <Play className="w-4 h-4" strokeWidth={2} />
                  <span>Preview Sample Shipment</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('vessel');
                    setVesselQueryInput(orderNotFoundQuery);
                    void runVesselAndContainerLookup(orderNotFoundQuery);
                  }}
                  className="auzio-btn auzio-btn-secondary text-[13px]"
                >
                  <Ship className="w-4 h-4" strokeWidth={1.75} />
                  <span>Search as Vessel / Container Instead</span>
                </button>
              </div>
            </div>
          </RevealOnScroll>
        )}

        {activeTab === 'order' && resolvedOrder && (
          <RevealOnScroll className="space-y-6">
            <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden shadow-sm">
              {/* Order Header Banner */}
              <div className="px-6 py-5 bg-[#0B1B33] text-white flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.08em] tabular-nums">
                    <span className="text-[#F87171]">{resolvedOrder.trackingCode}</span>
                    {resolvedOrder.isDemo && (
                      <span className="px-2 py-0.5 rounded bg-white/15 text-white text-[11px] tracking-normal normal-case">
                        Sample Preview Mode
                      </span>
                    )}
                  </div>
                  <h2 className="text-[20px] font-bold text-white leading-snug">
                    {resolvedOrder.vehicleTitle}
                  </h2>
                  <div className="text-[13px] text-[#CBD5E1] tabular-nums flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>Chassis / VIN: {resolvedOrder.chassisCode}</span>
                    <span aria-hidden="true">·</span>
                    <span>Stock: {resolvedOrder.vehicleStockCode}</span>
                    <span aria-hidden="true">·</span>
                    <span>Destination: {resolvedOrder.destinationPortName}</span>
                  </div>
                </div>

                <div className="flex items-start gap-4">
                  <div className="text-left sm:text-right tabular-nums">
                    <div className="text-[12px] text-[#CBD5E1]">
                      {resolvedOrder.lockedExchangeRate
                        ? 'Confirmed CIF (Locked FX)'
                        : 'Quoted CIF'}
                    </div>
                    <div className="text-[20px] font-bold">
                      {formatMoney(
                        resolvedOrder.quotedCifUsd,
                        resolvedOrder.lockedCurrency || resolvedOrder.currency,
                        recordRates
                      )}
                    </div>
                    <div className="text-[12px] text-[#CBD5E1] mt-0.5">
                      {SHIPPING_METHOD_LABELS[resolvedOrder.shippingMethod]}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setResolvedOrder(null)}
                    aria-label="Close order details"
                    title="Close order details"
                    className="p-2 rounded-[10px] bg-[#13284A] hover:bg-white/15 text-[#CBD5E1] hover:text-white transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                </div>
              </div>

              <div className="p-6 space-y-6">
                {/* 14-Stage Export Trade Pipeline Stepper */}
                {resolvedOrder.milestone === 'cancelled' ? (
                  <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-xl p-5 flex items-start gap-3 text-[#DC2626]">
                    <XCircle className="w-5 h-5 shrink-0 mt-0.5" strokeWidth={1.75} />
                    <div>
                      <div className="font-semibold text-[14px]">Order Cancelled</div>
                      <p className="text-[13px] mt-1 text-[#0F172A]">
                        {resolvedOrder.publicNote || MILESTONE_META.cancelled.description}
                      </p>
                    </div>
                  </div>
                ) : isTradeMilestone ? (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-[12px] font-bold text-[#64748B] uppercase tracking-[0.08em]">
                        14-Stage Export Trade Pipeline
                      </h3>
                      <span className="text-[13px] tabular-nums font-bold text-[#C8102E]">
                        Stage {activeTradeIdx + 1} of 14:{' '}
                        {TRADE_MILESTONE_META[resolvedOrder.milestone as TradeOrderMilestone].label}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                      {TRADE_MILESTONE_ORDER.map((step, index) => {
                        const isCompleted = index < activeTradeIdx;
                        const isCurrent = index === activeTradeIdx;
                        const meta = TRADE_MILESTONE_META[step];
                        return (
                          <div
                            key={step}
                            className={`p-3 rounded-xl border text-[13px] transition-colors ${
                              isCurrent
                                ? 'bg-[#FEF2F2] border-[#C8102E] text-[#0F172A] font-semibold shadow-2xs'
                                : isCompleted
                                  ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#0F172A]'
                                  : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#64748B]'
                            }`}
                          >
                            <div className="flex items-center justify-between text-[12px] tabular-nums mb-1">
                              <span>{String(index + 1).padStart(2, '0')}</span>
                              {isCompleted && (
                                <CheckCircle2
                                  className="w-4 h-4 text-[#16A34A]"
                                  strokeWidth={2}
                                />
                              )}
                              {isCurrent && (
                                <Clock className="w-4 h-4 text-[#C8102E]" strokeWidth={2} />
                              )}
                            </div>
                            <div className="leading-snug">{meta.shortLabel}</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <h3 className="text-[12px] font-bold text-[#64748B] uppercase tracking-[0.08em]">
                      Export Milestone Timeline
                    </h3>
                    <ol className="space-y-2.5">
                      {MILESTONE_ORDER.map((step, index) => {
                        const isCompleted = index < activeLegacyIdx;
                        const isCurrent = index === activeLegacyIdx;
                        const meta = MILESTONE_META[step];
                        return (
                          <li
                            key={step}
                            className={`flex items-start gap-3.5 p-3.5 rounded-xl border ${
                              isCurrent
                                ? 'bg-[#FEF2F2] border-[#C8102E]/40'
                                : isCompleted
                                  ? 'bg-[#F8FAFC] border-[#E2E8F0]'
                                  : 'bg-white border-[#E2E8F0] opacity-70'
                            }`}
                          >
                            <div className="mt-0.5 shrink-0">
                              {isCompleted ? (
                                <CheckCircle2
                                  className="w-5 h-5 text-[#16A34A]"
                                  strokeWidth={1.75}
                                />
                              ) : isCurrent ? (
                                <Clock className="w-5 h-5 text-[#C8102E]" strokeWidth={1.75} />
                              ) : (
                                <span className="w-5 h-5 rounded-full border-2 border-[#CBD5E1] inline-flex items-center justify-center text-[11px] tabular-nums text-[#64748B]">
                                  {index + 1}
                                </span>
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[14px] font-semibold text-[#0F172A]">
                                  {meta.label}
                                </span>
                                <span className="text-[12px] tabular-nums text-[#64748B]">
                                  {isCompleted
                                    ? 'Completed'
                                    : isCurrent
                                      ? 'Current Stage'
                                      : 'Pending'}
                                </span>
                              </div>
                              <p className="text-[13px] text-[#64748B] mt-0.5">
                                {meta.description}
                              </p>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                )}

                {/* Document Release Status Strip */}
                <div className="pt-4 border-t border-[#E2E8F0] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[13px] font-bold text-[#0F172A]">
                      <FileCheck2 className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
                      <span>Export Document Release Status</span>
                    </div>
                    {resolvedOrder.courierTrackingNumber && (
                      <span className="text-[12px] tabular-nums text-[#475569]">
                        Courier ({resolvedOrder.courierName || 'DHL Express'}):{' '}
                        <strong className="text-[#0F172A]">
                          {resolvedOrder.courierTrackingNumber}
                        </strong>
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    {orderDocumentStatus.map((docItem) => (
                      <div
                        key={docItem.key}
                        className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText
                            className={`w-4 h-4 shrink-0 ${
                              docItem.status === 'released'
                                ? 'text-[#16A34A]'
                                : docItem.status === 'ready'
                                  ? 'text-[#D97706]'
                                  : 'text-[#94A3B8]'
                            }`}
                            strokeWidth={1.75}
                          />
                          <span className="text-[13px] font-semibold text-[#0F172A] truncate">
                            {docItem.label}
                          </span>
                        </div>
                        <span
                          className={`text-[11px] font-bold whitespace-nowrap ${
                            docItem.status === 'released'
                              ? 'text-[#16A34A]'
                              : docItem.status === 'ready'
                                ? 'text-[#D97706]'
                                : 'text-[#64748B]'
                          }`}
                        >
                          {docItem.status === 'released'
                            ? 'Released'
                            : docItem.status === 'ready'
                              ? 'Prepared'
                              : 'Pending'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Linked Vessel, Container & Cross-Link to Tab 2 AIS Map */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-4 border-t border-[#E2E8F0]">
                  <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-5 flex flex-col justify-between gap-4">
                    <div className="space-y-3">
                      <div className="flex items-center gap-2 text-[13px] font-bold text-[#0F172A]">
                        <Anchor className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
                        <span>Linked Vessel &amp; Container Assignment</span>
                      </div>
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[13px] tabular-nums">
                        <div>
                          <dt className="text-[#64748B] text-[12px]">Assigned Vessel</dt>
                          <dd className="font-semibold text-[#0F172A]">
                            {resolvedOrder.vesselName || 'Pending Vessel Allocation'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#64748B] text-[12px]">Container / BL #</dt>
                          <dd className="font-semibold text-[#0F172A]">
                            {resolvedOrder.containerNumber || resolvedOrder.blNumber || 'Pending'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#64748B] text-[12px]">Port of Loading</dt>
                          <dd className="font-semibold text-[#0F172A]">
                            {resolvedOrder.loadingPort}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#64748B] text-[12px]">Estimated Arrival (ETA)</dt>
                          <dd className="font-semibold text-[#0F172A]">
                            {resolvedOrder.etaDate || 'To Be Confirmed'}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    {orderHasAssignedVessel && (
                      <button
                        type="button"
                        onClick={handleJumpToLiveVesselMap}
                        className="w-full sm:w-auto self-start inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[10px] bg-[#C8102E] hover:bg-[#A50D26] text-white text-[13px] font-semibold cursor-pointer transition-colors whitespace-nowrap"
                      >
                        <Radio className="w-4 h-4" strokeWidth={1.75} />
                        <span>View Live Vessel on AIS Map &rarr;</span>
                      </button>
                    )}
                  </div>

                  <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-5 space-y-2">
                    <div className="text-[13px] font-bold text-[#0F172A]">
                      Latest Yokohama Export Desk Update
                    </div>
                    <p className="text-[13px] text-[#475569] leading-relaxed">
                      {resolvedOrder.publicNote ||
                        'Our Yokohama export coordinators will update this record as inspection and carrier booking progress.'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </RevealOnScroll>
        )}

        {/* =================================================================== */}
        {/* TAB 2 RESULTS: LIVE VESSEL & CONTAINER AIS TELEMETRY                */}
        {/* =================================================================== */}
        {activeTab === 'vessel' && !vesselLoading && vesselNotFoundQuery && !activeVessel && (
          <RevealOnScroll>
            <div className="rounded-2xl bg-white border border-[#E2E8F0] p-8 text-center space-y-3 shadow-xs">
              <div className="w-14 h-14 rounded-full bg-[#F1F5F9] text-[#64748B] flex items-center justify-center mx-auto">
                <Ship className="w-6 h-6" strokeWidth={1.75} />
              </div>
              <h2 className="text-[18px] font-bold text-[#0F172A]">
                No vessel or container found for &ldquo;{vesselNotFoundQuery}&rdquo;
              </h2>
              <p className="text-[14px] text-[#64748B] max-w-lg mx-auto">
                {lookupNotice?.message ||
                  'Try a 7-digit IMO number (e.g. 9700524), 9-digit MMSI, active container number, or test with our live sample vessel.'}
              </p>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={handlePreviewSampleShipment}
                  className="auzio-btn auzio-btn-primary text-[13px]"
                >
                  <Play className="w-4 h-4" strokeWidth={2} />
                  <span>Preview Sample Vessel &amp; Container</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('order');
                    setOrderQueryInput(vesselNotFoundQuery);
                    void runOrderLookup(vesselNotFoundQuery);
                  }}
                  className="auzio-btn auzio-btn-secondary text-[13px]"
                >
                  <PackageSearch className="w-4 h-4" strokeWidth={1.75} />
                  <span>Search as Export Order Code</span>
                </button>
              </div>
            </div>
          </RevealOnScroll>
        )}

        {/* Multiple AIS Vessel Candidates Selector */}
        {activeTab === 'vessel' && candidates.length > 1 && (
          <RevealOnScroll>
            <div className="rounded-2xl bg-white border border-[#E2E8F0] p-5 space-y-3 shadow-xs">
              <div className="text-[13px] font-bold text-[#0F172A]">
                Multiple matching vessels found — select one to inspect live AIS:
              </div>
              <div className="flex flex-wrap gap-2">
                {candidates.slice(0, 8).map((cand) => (
                  <button
                    key={`${cand.imo}-${cand.mmsi}-${cand.name}`}
                    type="button"
                    onClick={() => {
                      const target = cand.mmsi || cand.imo || cand.name;
                      setVesselQueryInput(cand.name || target);
                      void runVesselAndContainerLookup(target);
                    }}
                    className="px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#C8102E] hover:bg-white text-[12px] font-semibold text-[#0F172A] tabular-nums cursor-pointer transition-colors"
                  >
                    {cand.name}
                    {cand.imo ? ` · IMO ${cand.imo}` : ''}
                    {cand.mmsi ? ` · MMSI ${cand.mmsi}` : ''}
                  </button>
                ))}
              </div>
            </div>
          </RevealOnScroll>
        )}

        {activeTab === 'vessel' && activeVessel && activeFreshness && (
          <RevealOnScroll className="space-y-6">
            {/* Matched Container / Bill of Lading Banner (when linked) */}
            {matchedContainer && (
              <div className="rounded-2xl bg-[#0B1B33] text-white p-5 sm:p-6 border border-white/10 shadow-sm flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-[#F87171] tabular-nums">
                    <Box className="w-4 h-4" strokeWidth={1.75} />
                    <span>Container {matchedContainer.containerNumber}</span>
                    {matchedContainer.blNumber && <span>· B/L {matchedContainer.blNumber}</span>}
                  </div>
                  <div className="text-[16px] font-bold text-white">
                    {matchedContainer.loadingPort} &rarr; {matchedContainer.dischargePort}
                  </div>
                  <div className="text-[13px] text-[#CBD5E1] tabular-nums">
                    {matchedContainer.shippingLine}
                    {matchedContainer.voyageNumber
                      ? ` · Voyage ${matchedContainer.voyageNumber}`
                      : ''}
                    {matchedContainer.sealNumber ? ` · Seal ${matchedContainer.sealNumber}` : ''}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[13px] tabular-nums">
                  <div className="px-3.5 py-2 rounded-xl bg-white/10 border border-white/15">
                    <div className="text-[11px] text-[#CBD5E1]">Container Stage</div>
                    <div className="font-bold text-white">
                      {CONTAINER_STAGE_LABELS[matchedContainer.stage] || matchedContainer.stage}
                    </div>
                  </div>
                  <div className="px-3.5 py-2 rounded-xl bg-white/10 border border-white/15">
                    <div className="text-[11px] text-[#CBD5E1]">ETD / Est. ETA</div>
                    <div className="font-bold text-white">
                      {matchedContainer.etdDate || 'TBD'} &rarr; {matchedContainer.etaDate || 'TBD'}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Live Interactive Satellite Vessel Map */}
            <div className="rounded-2xl overflow-hidden border border-[#E2E8F0] shadow-sm bg-white">
              <VesselLeafletMap
                vessels={[activeVessel]}
                selectedVesselId={activeVessel.id}
                onSelectVessel={setSelectedVesselId}
                heightClass="h-[460px]"
              />
            </div>

            {/* Live AIS Vessel Telemetry Card */}
            <div className="rounded-2xl bg-white border border-[#E2E8F0] p-6 space-y-5 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E2E8F0] pb-4">
                <div>
                  <div className="text-[12px] tabular-nums text-[#C8102E] font-bold">
                    {activeVessel.imo ? `IMO ${activeVessel.imo}` : ''}
                    {activeVessel.imo && activeVessel.mmsi ? ' · ' : ''}
                    {activeVessel.mmsi ? `MMSI ${activeVessel.mmsi}` : ''}
                    {activeVessel.callSign ? ` · Call Sign ${activeVessel.callSign}` : ''}
                  </div>
                  <h2 className="text-[22px] font-bold text-[#0F172A] mt-0.5">
                    {activeVessel.name}
                  </h2>
                  <div className="text-[13px] text-[#64748B] mt-0.5">
                    {activeVessel.carrier ? `${activeVessel.carrier} · ` : ''}
                    {activeVessel.voyageNumber ? `Voyage ${activeVessel.voyageNumber} · ` : ''}
                    Route:{' '}
                    {matchedContainer?.loadingPort || activeVessel.originPort || 'Yokohama, Japan'}{' '}
                    &rarr;{' '}
                    {matchedContainer?.dischargePort ||
                      activeVessel.aisDestination ||
                      activeVessel.destinationPort ||
                      'TBD'}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {activeVessel.id.startsWith('live-') &&
                    canRegisterVessels &&
                    onQuickRegisterVessel && (
                      <button
                        type="button"
                        disabled={savingToFleet}
                        onClick={async () => {
                          setSavingToFleet(true);
                          try {
                            await onQuickRegisterVessel(activeVessel);
                          } finally {
                            setSavingToFleet(false);
                          }
                        }}
                        className="auzio-btn auzio-btn-admin auzio-btn-primary"
                      >
                        {savingToFleet ? (
                          <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.75} />
                        ) : (
                          <PlusCircle className="w-4 h-4" strokeWidth={1.75} />
                        )}
                        Save to Fleet Roster
                      </button>
                    )}

                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold ${
                      activeFreshness.status === 'live'
                        ? 'bg-[#F0FDF4] text-[#16A34A] border border-[#BBF7D0]'
                        : activeFreshness.status === 'outdated' ||
                            activeFreshness.status === 'stale'
                          ? 'bg-[#FFFBEB] text-[#D97706] border border-[#FDE68A]'
                          : 'bg-[#F8FAFC] text-[#475569] border border-[#E2E8F0]'
                    }`}
                  >
                    {activeFreshness.status === 'outdated' ||
                    activeFreshness.status === 'stale' ? (
                      <AlertTriangle className="w-3.5 h-3.5" strokeWidth={1.75} />
                    ) : (
                      <Radio className="w-3.5 h-3.5" strokeWidth={1.75} />
                    )}
                    {activeFreshness.label}
                  </span>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedVesselId(null);
                      setMatchedContainer(null);
                      setDemoVesselFallback(null);
                    }}
                    aria-label="Close vessel telemetry"
                    className="p-2 rounded-lg border border-[#E2E8F0] text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
                  >
                    <X className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                </div>
              </div>

              {(activeFreshness.status === 'outdated' || activeFreshness.status === 'stale') && (
                <div className="p-3.5 bg-[#FFFBEB] border border-[#FDE68A] rounded-xl text-[13px] text-[#0F172A] flex items-start gap-2.5">
                  <AlertTriangle
                    className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5"
                    strokeWidth={1.75}
                  />
                  <div>
                    <strong>Delayed AIS Position Notice:</strong> The last automated AIS broadcast
                    for {activeVessel.name} was received on{' '}
                    {new Date(activeVessel.lastAisUpdateAt).toLocaleString()}. Deep-ocean vessels
                    outside coastal terrestrial AIS receivers update intermittently.
                  </div>
                </div>
              )}

              {/* 5-Metric Live Telemetry Grid: Speed, Heading, Port of Loading, Destination Port, ETA */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-[13px]">
                <div className="p-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl">
                  <div className="text-[12px] font-semibold text-[#64748B] flex items-center gap-1.5">
                    <Gauge className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
                    Speed (Knots)
                  </div>
                  <div className="tabular-nums font-bold text-[#0F172A] text-[16px] mt-1.5">
                    {typeof activeVessel.speedKnots === 'number'
                      ? `${activeVessel.speedKnots.toFixed(1)} kn`
                      : 'N/A'}
                  </div>
                </div>

                <div className="p-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl">
                  <div className="text-[12px] font-semibold text-[#64748B] flex items-center gap-1.5">
                    <Compass className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
                    Course / Heading
                  </div>
                  <div className="tabular-nums font-bold text-[#0F172A] text-[16px] mt-1.5">
                    {typeof activeVessel.courseDeg === 'number'
                      ? `${activeVessel.courseDeg.toFixed(1)}°`
                      : '—'}
                    {typeof activeVessel.headingDeg === 'number'
                      ? ` / ${activeVessel.headingDeg}°`
                      : ''}
                  </div>
                </div>

                <div className="p-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl">
                  <div className="text-[12px] font-semibold text-[#64748B] flex items-center gap-1.5">
                    <Anchor className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
                    Port of Loading
                  </div>
                  <div
                    className="font-bold text-[#0F172A] text-[15px] mt-1.5 truncate"
                    title={matchedContainer?.loadingPort || activeVessel.originPort || 'Yokohama'}
                  >
                    {matchedContainer?.loadingPort || activeVessel.originPort || 'Yokohama, Japan'}
                  </div>
                </div>

                <div className="p-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl">
                  <div className="text-[12px] font-semibold text-[#64748B] flex items-center gap-1.5">
                    <Navigation className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
                    Destination Port
                  </div>
                  <div
                    className="font-bold text-[#0F172A] text-[15px] mt-1.5 truncate"
                    title={
                      matchedContainer?.dischargePort ||
                      activeVessel.aisDestination ||
                      activeVessel.destinationPort ||
                      'Pending'
                    }
                  >
                    {matchedContainer?.dischargePort ||
                      activeVessel.aisDestination ||
                      activeVessel.destinationPort ||
                      'Pending'}
                  </div>
                </div>

                <div className="p-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl col-span-2 md:col-span-1">
                  <div className="text-[12px] font-semibold text-[#64748B] flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
                    Estimated ETA
                  </div>
                  <div className="tabular-nums font-bold text-[#0F172A] text-[15px] mt-1.5 truncate">
                    {matchedContainer?.etaDate ||
                      activeVessel.etaReported ||
                      activeVessel.etaManual ||
                      'Pending'}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
                <div className="p-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl space-y-1">
                  <div className="text-[12px] font-semibold text-[#64748B] flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
                    Live Coordinates &amp; Navigation Status
                  </div>
                  <div className="tabular-nums text-[#0F172A] font-semibold">
                    {typeof activeVessel.latitude === 'number' &&
                    typeof activeVessel.longitude === 'number'
                      ? `${activeVessel.latitude.toFixed(4)}°, ${activeVessel.longitude.toFixed(4)}°`
                      : typeof activeVessel.manualLatitude === 'number' &&
                          typeof activeVessel.manualLongitude === 'number'
                        ? `${activeVessel.manualLatitude.toFixed(4)}°, ${activeVessel.manualLongitude.toFixed(4)}° (Carrier Fix)`
                        : 'Awaiting coordinates'}
                  </div>
                  <div className="text-[#64748B]">
                    {activeTelemetry?.navStatusText ||
                      formatNavigationalStatus(activeVessel.navStatus)}
                    {activeVessel.lastAisUpdateAt
                      ? ` · Last AIS: ${new Date(activeVessel.lastAisUpdateAt).toLocaleString()}`
                      : ''}
                  </div>
                </div>

                <div className="p-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl space-y-1">
                  <div className="text-[12px] font-semibold text-[#64748B]">
                    Port Call &amp; Operations Desk Notes
                  </div>
                  <div className="font-semibold text-[#0F172A]">
                    {activeVessel.manualStatus ||
                      (activeVessel.originPort
                        ? `Last Port: ${activeVessel.originPort}`
                        : 'Carrier schedule monitored by Yokohama Operations Desk')}
                  </div>
                  <div className="text-[#64748B]">
                    {activeVessel.manualLocationNote ||
                      'When vessels sail outside coastal AIS range, operations coordinators post verified carrier checkpoints here.'}
                  </div>
                </div>
              </div>
            </div>
          </RevealOnScroll>
        )}

        {/* Attribution Footer Card */}
        <RevealOnScroll delayMs={100}>
          <div className="p-4 bg-white border border-[#E2E8F0] rounded-2xl flex items-start gap-3 text-[13px] text-[#64748B]">
            <ShieldCheck className="w-5 h-5 text-[#64748B] shrink-0 mt-0.5" strokeWidth={1.75} />
            <p>
              Vessel AIS telemetry powered by{' '}
              <a
                href="https://aisstream.io/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#C8102E] font-semibold hover:text-[#A50D26]"
              >
                AISStream
              </a>{' '}
              &amp; Global Maritime AIS feeds, rendered on{' '}
              <a
                href="https://mapsplatform.google.com/?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#C8102E] font-semibold hover:text-[#A50D26]"
              >
                Google Maps Platform
              </a>{' '}
              Satellite imagery. AIS positions depend on coastal and satellite receiver coverage;
              always confirm official discharge schedules with your Auzio Traders export
              coordinator.
            </p>
          </div>
        </RevealOnScroll>
      </div>
    </div>
  );
}
