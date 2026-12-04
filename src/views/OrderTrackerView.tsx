import {
  AlertTriangle,
  Anchor,
  CheckCircle2,
  Clock,
  Compass,
  Gauge,
  Loader2,
  MapPin,
  Navigation,
  PackageSearch,
  PlusCircle,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Ship,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { VesselLeafletMap } from '../components/VesselLeafletMap';
import {
  formatMoney,
  MILESTONE_META,
  MILESTONE_ORDER,
  SHIPPING_METHOD_LABELS,
  TRADE_MILESTONE_META,
  TRADE_MILESTONE_ORDER,
} from '../data/ports';
import { SEED_ORDERS } from '../data/seedData';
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
  ExportOrder,
  LiveVesselTelemetry,
  OrderMilestone,
  OrderStatusRecord,
  RegisteredVessel,
  TradeOrderMilestone,
} from '../types/portal';

const QUICK_REAL_VESSELS = [
  { label: 'IMO 9700524 · TRAVIATA', query: '9700524' },
  { label: 'IMO 9684976 · HOEGH TARGET', query: '9684976' },
  { label: 'IMO 9446013 · MORNING LILY', query: '9446013' },
];

interface OrderTrackerViewProps {
  initialCode?: string;
  settings: CompanySettings;
  vessels?: RegisteredVessel[];
  liveAisPositions?: Record<string, LiveVesselTelemetry>;
  aisStatus?: AisServiceStatusResponse | null;
  orders?: ExportOrder[];
  canRegisterVessels?: boolean;
  onRefreshPositions?: () => Promise<void>;
  onQuickRegisterVessel?: (vessel: RegisteredVessel) => Promise<void>;
}

export function OrderTrackerView({
  initialCode,
  settings,
  vessels = [],
  liveAisPositions = {},
  aisStatus = null,
  orders = [],
  canRegisterVessels = false,
  onRefreshPositions,
  onQuickRegisterVessel,
}: OrderTrackerViewProps) {
  const [queryInput, setQueryInput] = useState(initialCode || '');
  const [rosterFilter, setRosterFilter] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [savingToFleet, setSavingToFleet] = useState(false);
  const [searchedQuery, setSearchedQuery] = useState('');
  const [record, setRecord] = useState<OrderStatusRecord | null>(null);
  const [resolvedMap, setResolvedMap] = useState<Record<string, LiveVesselTelemetry>>({});
  const [candidates, setCandidates] = useState<VesselSearchCandidate[]>([]);
  const [lookupNotice, setLookupNotice] = useState<VesselLookupResponse | null>(null);
  const [error, setError] = useState('');
  const [notFoundQuery, setNotFoundQuery] = useState('');
  const [selectedVesselId, setSelectedVesselId] = useState<string | null>(vessels[0]?.id || null);
  const [resolvingOrderVessel, setResolvingOrderVessel] = useState(false);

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

    return [...extras, ...enrichedRegistered].filter((v) => !isTestVessel(v));
  }, [vessels, liveAisPositions, resolvedMap]);

  const filteredVessels = useMemo(() => {
    const q = rosterFilter.trim().toLowerCase();
    if (!q) return combinedVessels;
    return combinedVessels.filter((v) => {
      const assignedOrders = [...orders, ...SEED_ORDERS].filter(
        (o) =>
          o.vesselId === v.id ||
          (o.vesselMmsi && o.vesselMmsi === v.mmsi) ||
          (o.vesselName && o.vesselName.toLowerCase() === v.name.toLowerCase())
      );
      const matchesOrder = assignedOrders.some(
        (o) =>
          o.trackingCode.toLowerCase().includes(q) ||
          o.orderNumber.toLowerCase().includes(q) ||
          o.vehicleStockCode.toLowerCase().includes(q)
      );
      return (
        v.name.toLowerCase().includes(q) ||
        v.mmsi.includes(q) ||
        v.imo.includes(q) ||
        v.carrier.toLowerCase().includes(q) ||
        v.destinationPort.toLowerCase().includes(q) ||
        v.aisDestination.toLowerCase().includes(q) ||
        matchesOrder
      );
    });
  }, [combinedVessels, orders, rosterFilter]);

  useEffect(() => {
    if (
      (!selectedVesselId || !filteredVessels.some((v) => v.id === selectedVesselId)) &&
      filteredVessels.length > 0
    ) {
      setSelectedVesselId(filteredVessels[0].id);
    }
  }, [filteredVessels, selectedVesselId]);

  const activeVessel = useMemo(
    () => combinedVessels.find((v) => v.id === selectedVesselId) || filteredVessels[0] || null,
    [combinedVessels, filteredVessels, selectedVesselId]
  );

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
  const isTemporaryLiveVessel = Boolean(activeVessel && activeVessel.id.startsWith('live-'));

  const assignedOrdersForVessel = useMemo(() => {
    if (!activeVessel) return [];
    const seen = new Set<string>();
    return [...orders, ...SEED_ORDERS].filter((o) => {
      if (seen.has(o.trackingCode)) return false;
      const matches =
        o.vesselId === activeVessel.id ||
        (o.vesselMmsi && o.vesselMmsi === activeVessel.mmsi) ||
        (o.vesselName && o.vesselName.toLowerCase() === activeVessel.name.toLowerCase());
      if (matches) {
        seen.add(o.trackingCode);
        return true;
      }
      return false;
    });
  }, [orders, activeVessel]);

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

  const runVesselDirectLookup = useCallback(
    async (rawQuery: string, bypassCache = false, showNotice = true) => {
      const cleaned = rawQuery.trim();
      const res = await lookupVesselByNumber(cleaned, bypassCache);
      setCandidates(res.candidates || []);
      if (showNotice) {
        setLookupNotice(res);
      }
      if (res.ok && res.vessel) {
        selectVesselForTelemetry(res.vessel);
        setNotFoundQuery('');
        if (onRefreshPositions) {
          void onRefreshPositions();
        }
        return true;
      }
      return false;
    },
    [onRefreshPositions, selectVesselForTelemetry]
  );

  const runUnifiedLookup = useCallback(
    async (raw: string) => {
      const trimmed = raw.trim();
      if (trimmed.length < 2) {
        setError('Enter an Export Order Code (AUZ-2026-...), 7-digit IMO, 9-digit MMSI, or vessel name.');
        return;
      }

      const normalized = trimmed.toUpperCase();
      setLoading(true);
      setError('');
      setNotFoundQuery('');
      setLookupNotice(null);
      setCandidates([]);
      setSearchedQuery(trimmed);

      try {
        const looksLikeOrderCode = /^AUZ-/i.test(normalized) || /^ORD-/i.test(normalized);
        const strippedDigits = normalized
          .replace(/^(?:IMO|MMSI)\s*[:#-]?\s*/i, '')
          .replace(/\D/g, '');
        const looksLikeVesselNumber =
          /^(?:IMO|MMSI)\b/i.test(normalized) ||
          (/^\d{7}$/.test(strippedDigits) && /^[\d\s-]+$/.test(trimmed)) ||
          (/^\d{9}$/.test(strippedDigits) && /^[\d\s-]+$/.test(trimmed));

        // 1. Direct vessel number (IMO / MMSI)
        if (looksLikeVesselNumber) {
          setRecord(null);
          const ok = await runVesselDirectLookup(trimmed, false, true);
          if (!ok) setNotFoundQuery(trimmed);
          return;
        }

        // 2. Check Export Orders (Firestore public tracker, live orders, and sample orders)
        let foundOrder: OrderStatusRecord | null = null;
        if (looksLikeOrderCode || normalized.length >= 6) {
          try {
            foundOrder = await lookupOrderStatus(normalized);
          } catch {
            foundOrder = null;
          }
        }

        if (!foundOrder) {
          const localMatch = [...orders, ...SEED_ORDERS].find(
            (o) =>
              o.trackingCode.toUpperCase() === normalized ||
              o.orderNumber.toUpperCase() === normalized ||
              (o.blNumber && o.blNumber.toUpperCase() === normalized)
          );
          if (localMatch) {
            foundOrder = {
              trackingCode: localMatch.trackingCode,
              inquiryId: localMatch.id,
              vehicleStockCode: localMatch.vehicleStockCode,
              vehicleTitle: localMatch.vehicleTitle,
              destinationPortName: localMatch.destinationPortName,
              shippingMethod: localMatch.shippingMethod,
              quotedCifUsd: localMatch.totalCifUsd,
              currency: localMatch.currency,
              milestone: localMatch.milestone,
              vesselName: localMatch.vesselName,
              vesselId: localMatch.vesselId,
              vesselMmsi: localMatch.vesselMmsi,
              etaDate: localMatch.etaDate,
              publicNote: `Vessel ${localMatch.vesselName || 'TBD'}${localMatch.voyageNumber ? ` (${localMatch.voyageNumber})` : ''} — ETD ${localMatch.etdDate || 'TBD'}, Est. ETA ${localMatch.etaDate || 'TBD'}.`,
            };
          }
        }

        if (foundOrder) {
          setRecord(foundOrder);
          setNotFoundQuery('');

          // Automatically highlight or resolve the order's assigned vessel on the live map below
          const rosterMatch = combinedVessels.find(
            (v) =>
              (foundOrder!.vesselId && v.id === foundOrder!.vesselId) ||
              (foundOrder!.vesselMmsi && v.mmsi === foundOrder!.vesselMmsi) ||
              (foundOrder!.vesselName && v.name.toLowerCase() === foundOrder!.vesselName.toLowerCase())
          );

          if (rosterMatch) {
            setSelectedVesselId(rosterMatch.id);
          }

          const hasCoords =
            rosterMatch && rosterMatch.latitude !== null && rosterMatch.longitude !== null;
          const vesselTarget = (foundOrder.vesselMmsi || foundOrder.vesselName || '').trim();
          if (!hasCoords && vesselTarget.length >= 3 && !/pending|tbd/i.test(vesselTarget)) {
            setResolvingOrderVessel(true);
            void lookupVesselByNumber(vesselTarget)
              .then((res) => {
                if (res.ok && res.vessel) {
                  selectVesselForTelemetry(res.vessel);
                }
              })
              .catch(() => {
                // Non-blocking fallback
              })
              .finally(() => {
                setResolvingOrderVessel(false);
              });
          }
          return;
        }

        // 3. No order matched -> resolve as a Vessel Name / Number via live AIS
        setRecord(null);
        const ok = await runVesselDirectLookup(trimmed, false, true);
        if (!ok) {
          setNotFoundQuery(trimmed);
        }
      } catch {
        setError('Unable to reach shipment & vessel tracker right now. Please try again.');
      } finally {
        setLoading(false);
      }
    },
    [combinedVessels, orders, runVesselDirectLookup, selectVesselForTelemetry]
  );

  useEffect(() => {
    if (initialCode) {
      setQueryInput(initialCode);
      void runUnifiedLookup(initialCode);
    }
  }, [initialCode]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runUnifiedLookup(queryInput);
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      if (onRefreshPositions) {
        await onRefreshPositions();
      }
      if (activeVessel) {
        const target = activeVessel.mmsi || activeVessel.imo || activeVessel.name;
        if (target) {
          await runVesselDirectLookup(target, true, true);
        }
      }
    } finally {
      setRefreshing(false);
    }
  };

  const isTradeMilestone =
    record !== null &&
    TRADE_MILESTONE_ORDER.includes(record.milestone as TradeOrderMilestone);

  const activeTradeIdx = isTradeMilestone
    ? TRADE_MILESTONE_ORDER.indexOf(record!.milestone as TradeOrderMilestone)
    : -1;

  const activeLegacyIdx =
    record && !isTradeMilestone
      ? MILESTONE_ORDER.indexOf(record.milestone as OrderMilestone)
      : -1;

  const recordRates = useMemo(() => {
    if (
      record &&
      record.lockedCurrency &&
      record.lockedCurrency !== 'USD' &&
      typeof record.lockedExchangeRate === 'number' &&
      record.lockedExchangeRate > 0
    ) {
      return {
        ...settings.exchangeRates,
        [record.lockedCurrency]: record.lockedExchangeRate,
      };
    }
    return settings.exchangeRates;
  }, [record, settings.exchangeRates]);

  // Determine if a matched vessel should be displayed for the currently looked-up valid order
  const orderMatchedVessel = useMemo<RegisteredVessel | null>(() => {
    if (!record) return null;
    return (
      combinedVessels.find(
        (v) =>
          (record.vesselId && v.id === record.vesselId) ||
          (record.vesselMmsi && v.mmsi === record.vesselMmsi) ||
          (record.vesselName && v.name.toLowerCase() === record.vesselName.toLowerCase())
      ) ||
      (activeVessel &&
      record.vesselName &&
      activeVessel.name.toLowerCase() === record.vesselName.toLowerCase()
        ? activeVessel
        : null)
    );
  }, [record, combinedVessels, activeVessel]);

  const orderMatchedFreshness = orderMatchedVessel ? getVesselFreshness(orderMatchedVessel) : null;
  const orderMatchedTelemetry = useMemo<LiveVesselTelemetry | null>(() => {
    if (!orderMatchedVessel) return null;
    return (
      resolvedMap[orderMatchedVessel.mmsi] ||
      liveAisPositions[orderMatchedVessel.mmsi] ||
      Object.values(resolvedMap).find(
        (t) => orderMatchedVessel.imo && t.imo === orderMatchedVessel.imo
      ) ||
      null
    );
  }, [orderMatchedVessel, resolvedMap, liveAisPositions]);

  return (
    <div className="auzio-container py-12 sm:py-16 pb-24 space-y-8">
      {/* Unified Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#E5E7EB] pb-6">
        <div className="space-y-2">
          <div className="auzio-eyebrow inline-flex items-center gap-2">
            <Radio className="w-4 h-4" strokeWidth={1.75} />
            Export Orders &amp; Live Global Maritime AIS
          </div>
          <h1 className="auzio-h1 text-[#111827]">Track Your Shipment</h1>
          <p className="text-[16px] text-[#6B7280] max-w-2xl leading-relaxed">
            Enter your <strong className="text-[#111827]">Export Order Code</strong> (
            <span className="tabular-nums text-[#111827] font-medium">AUZ-2026-XXXXXX</span>) to
            follow your 14-stage export pipeline and live vessel position.
          </p>
        </div>

        {record && (
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="auzio-btn auzio-btn-secondary self-start md:self-auto"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} strokeWidth={1.75} />
            Refresh Live Position
          </button>
        )}
      </div>

      {/* Search Box (Navy + Subtle Pattern) */}
      <div className="auzio-navy-pattern text-white rounded-2xl p-6 sm:p-8 border border-white/10 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="text-[12px] font-semibold text-[#C8102E] uppercase tracking-[0.08em] flex items-center gap-2">
              <Search className="w-4 h-4" strokeWidth={1.75} />
              Order &amp; Shipment Tracking Lookup
            </div>
            <p className="text-[14px] text-[#CBD5E1] mt-1">
              Enter your Auzio export order code or Bill of Lading reference to view shipment milestones and assigned vessel telemetry.
            </p>
          </div>
          <span className="shrink-0 inline-flex items-center gap-2 text-[12px] font-semibold text-[#CBD5E1]">
            <span
              className={`w-2 h-2 rounded-full ${
                aisStatus?.connected ? 'bg-[#16A34A]' : 'bg-[#CBD5E1]'
              }`}
            />
            {aisStatus?.connected ? 'Live AIS Feed Active' : 'Global AIS Ready'}
          </span>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Ship
              className="w-5 h-5 text-[#CBD5E1] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={1.75}
            />
            <input
              type="text"
              maxLength={60}
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Enter Export Order Code (e.g. AUZ-2026-XXXXXX) or Bill of Lading..."
              className="w-full h-[44px] pl-11 pr-4 text-[14px] tabular-nums bg-[#13284A] border border-white/20 rounded-[10px] text-white placeholder:text-[#CBD5E1]/60 focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/25"
            />
          </div>
          <button
            type="submit"
            disabled={loading || queryInput.trim().length < 2}
            className="auzio-btn auzio-btn-primary shrink-0"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.75} />
                Tracking...
              </>
            ) : (
              <>
                <Search className="w-4 h-4" strokeWidth={1.75} />
                Track
              </>
            )}
          </button>
        </form>

        {error && (
          <div className="p-3 rounded-[10px] text-[13px] border bg-[#DC2626]/15 border-[#DC2626]/40 text-white">
            {error}
          </div>
        )}
      </div>

      {/* Empty Ready State (before a valid order code is entered) */}
      {!loading && !record && !notFoundQuery && !error && (
        <div className="auzio-card-web text-center py-12 px-6 space-y-3">
          <div className="w-14 h-14 rounded-full bg-[#F3F4F6] text-[#6B7280] flex items-center justify-center mx-auto">
            <PackageSearch className="w-6 h-6" strokeWidth={1.75} />
          </div>
          <h2 className="auzio-h3 text-[#111827]">Enter your order code to view live tracking</h2>
          <p className="text-[14px] text-[#6B7280] max-w-md mx-auto leading-relaxed">
            For buyer privacy, vessel assignments and shipment progress are only shown once you enter a valid Auzio export order code above.
          </p>
        </div>
      )}

      {/* Not Found Notice */}
      {!loading && notFoundQuery && !record && !error && (
        <div className="auzio-card-web p-8 text-center space-y-2.5">
          <div className="w-14 h-14 rounded-full bg-[#F3F4F6] text-[#6B7280] flex items-center justify-center mx-auto">
            <PackageSearch className="w-6 h-6" strokeWidth={1.75} />
          </div>
          <h2 className="auzio-h3 text-[#111827]">
            No shipment found for &ldquo;{searchedQuery}&rdquo;
          </h2>
          <p className="text-[14px] text-[#6B7280] max-w-md mx-auto">
            Verify your <span className="tabular-nums font-medium text-[#111827]">AUZ-2026-XXXXXX</span>{' '}
            export order code or contact{' '}
            <a
              href={`mailto:${settings.supportEmail}`}
              className="text-[#C8102E] hover:text-[#A50D26] font-semibold"
            >
              {settings.supportEmail}
            </a>
            .
          </p>
        </div>
      )}

      {/* Matched Export Order Pipeline Card */}
      {record && (
        <div className="bg-white border border-[#E5E7EB] rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
          <div className="px-6 py-5 bg-[#0B1B33] text-white flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-[12px] font-semibold uppercase tracking-[0.08em] tabular-nums text-[#C8102E]">
                {record.trackingCode}
              </div>
              <h2 className="auzio-h3 text-white mt-0.5">{record.vehicleTitle}</h2>
              <div className="text-[13px] text-[#CBD5E1] tabular-nums mt-1">
                Stock {record.vehicleStockCode} · Destination: {record.destinationPortName}
              </div>
            </div>
            <div className="flex items-start gap-4">
              <div className="text-left sm:text-right tabular-nums">
                <div className="text-[12px] text-[#CBD5E1]">
                  {record.lockedExchangeRate ? 'Confirmed CIF (Locked FX)' : 'Quoted CIF'}
                </div>
                <div className="text-[20px] font-bold">
                  {formatMoney(
                    record.quotedCifUsd,
                    record.lockedCurrency || record.currency,
                    recordRates
                  )}
                </div>
                <div className="text-[12px] text-[#CBD5E1] mt-0.5">
                  {SHIPPING_METHOD_LABELS[record.shippingMethod]}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRecord(null)}
                aria-label="Close order details"
                title="Close order details"
                className="p-2 rounded-[10px] bg-[#13284A] hover:bg-white/15 text-[#CBD5E1] hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>
          </div>

          <div className="p-6 space-y-6">
            {record.milestone === 'cancelled' ? (
              <div className="bg-[#DC2626]/10 border border-[#DC2626]/25 rounded-xl p-5 flex items-start gap-3 text-[#DC2626]">
                <XCircle className="w-5 h-5 shrink-0 mt-0.5" strokeWidth={1.75} />
                <div>
                  <div className="font-semibold text-[14px]">Order Cancelled</div>
                  <p className="text-[13px] mt-1 text-[#111827]">
                    {record.publicNote || MILESTONE_META.cancelled.description}
                  </p>
                </div>
              </div>
            ) : isTradeMilestone ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[12px] font-semibold text-[#6B7280] uppercase tracking-[0.08em]">
                    14-Stage Export Trade Pipeline
                  </h3>
                  <span className="text-[13px] tabular-nums font-semibold text-[#C8102E]">
                    Stage {activeTradeIdx + 1} of 14:{' '}
                    {TRADE_MILESTONE_META[record.milestone as TradeOrderMilestone].label}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                  {TRADE_MILESTONE_ORDER.map((step, index) => {
                    const isCompleted = index < activeTradeIdx;
                    const isCurrent = index === activeTradeIdx;
                    const meta = TRADE_MILESTONE_META[step];
                    return (
                      <div
                        key={step}
                        className={`p-3 rounded-xl border text-[13px] ${
                          isCurrent
                            ? 'bg-[#C8102E]/5 border-[#C8102E] text-[#111827] font-semibold'
                            : isCompleted
                              ? 'bg-[#16A34A]/5 border-[#16A34A]/30 text-[#111827]'
                              : 'bg-white border-[#E5E7EB] text-[#6B7280]'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[12px] tabular-nums mb-1">
                          <span>{String(index + 1).padStart(2, '0')}</span>
                          {isCompleted && (
                            <CheckCircle2 className="w-4 h-4 text-[#16A34A]" strokeWidth={1.75} />
                          )}
                          {isCurrent && (
                            <Clock className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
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
                <h3 className="text-[12px] font-semibold text-[#6B7280] uppercase tracking-[0.08em]">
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
                            ? 'bg-[#C8102E]/5 border-[#C8102E]/40'
                            : isCompleted
                              ? 'bg-[#F7F8FA] border-[#E5E7EB]'
                              : 'bg-white border-[#E5E7EB] opacity-70'
                        }`}
                      >
                        <div className="mt-0.5 shrink-0">
                          {isCompleted ? (
                            <CheckCircle2 className="w-5 h-5 text-[#16A34A]" strokeWidth={1.75} />
                          ) : isCurrent ? (
                            <Clock className="w-5 h-5 text-[#C8102E]" strokeWidth={1.75} />
                          ) : (
                            <span className="w-5 h-5 rounded-full border-2 border-[#E5E7EB] inline-flex items-center justify-center text-[11px] tabular-nums text-[#6B7280]">
                              {index + 1}
                            </span>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[14px] font-semibold text-[#111827]">
                              {meta.label}
                            </span>
                            <span className="text-[12px] tabular-nums text-[#6B7280]">
                              {isCompleted ? 'Completed' : isCurrent ? 'Current Stage' : 'Pending'}
                            </span>
                          </div>
                          <p className="text-[13px] text-[#6B7280] mt-0.5">{meta.description}</p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}

            {/* Assigned Vessel & Coordinator Notes */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-[#E5E7EB]">
              <div className="bg-[#F7F8FA] border border-[#E5E7EB] rounded-xl p-4">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2 text-[13px] font-semibold text-[#111827]">
                    <Anchor className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
                    <span>Vessel &amp; Sailing Schedule</span>
                  </div>
                  {resolvingOrderVessel && (
                    <span className="inline-flex items-center gap-1 text-[12px] tabular-nums text-[#C8102E]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.75} />
                      Locating vessel...
                    </span>
                  )}
                </div>
                <div className="space-y-1.5 text-[13px]">
                  <div className="flex justify-between">
                    <span className="text-[#6B7280]">Assigned Vessel:</span>
                    <span className="tabular-nums font-semibold text-[#111827]">
                      {record.vesselName || 'Pending Vessel Allocation'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#6B7280]">Estimated Arrival (ETA):</span>
                    <span className="tabular-nums font-semibold text-[#111827]">
                      {record.etaDate || 'To Be Confirmed'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="bg-[#F7F8FA] border border-[#E5E7EB] rounded-xl p-4">
                <div className="text-[13px] font-semibold text-[#111827] mb-1.5">
                  Latest Yokohama Export Desk Update
                </div>
                <p className="text-[13px] text-[#6B7280] leading-relaxed">
                  {record.publicNote ||
                    'Our Yokohama export coordinators will update this record as inspection and carrier booking progress.'}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Live Vessel Map & Telemetry — shown ONLY after a valid order code resolves to a vessel */}
      {record && orderMatchedVessel && orderMatchedFreshness && (
        <div className="space-y-6">
          <VesselLeafletMap
            vessels={[orderMatchedVessel]}
            selectedVesselId={orderMatchedVessel.id}
            onSelectVessel={setSelectedVesselId}
            heightClass="h-[440px]"
          />

          <div className="auzio-card-web space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E5E7EB] pb-4">
              <div>
                <div className="text-[12px] tabular-nums text-[#C8102E] font-semibold">
                  {orderMatchedVessel.imo ? `IMO ${orderMatchedVessel.imo}` : ''}
                  {orderMatchedVessel.imo && orderMatchedVessel.mmsi ? ' · ' : ''}
                  {orderMatchedVessel.mmsi ? `MMSI ${orderMatchedVessel.mmsi}` : ''}
                  {orderMatchedVessel.callSign ? ` · Call Sign ${orderMatchedVessel.callSign}` : ''}
                </div>
                <h2 className="auzio-h3 text-[#111827] mt-0.5">{orderMatchedVessel.name}</h2>
                <div className="text-[13px] text-[#6B7280] mt-0.5">
                  {orderMatchedVessel.carrier ? `${orderMatchedVessel.carrier} · ` : ''}
                  {orderMatchedVessel.voyageNumber ? `Voyage ${orderMatchedVessel.voyageNumber} · ` : ''}
                  Route: {orderMatchedVessel.originPort || 'Last Port N/A'} &rarr;{' '}
                  {orderMatchedVessel.aisDestination || orderMatchedVessel.destinationPort || 'TBD'}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {orderMatchedVessel.id.startsWith('live-') &&
                  canRegisterVessels &&
                  onQuickRegisterVessel && (
                    <button
                      type="button"
                      disabled={savingToFleet}
                      onClick={async () => {
                        setSavingToFleet(true);
                        try {
                          await onQuickRegisterVessel(orderMatchedVessel);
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
                  className={`auzio-badge ${
                    orderMatchedFreshness.status === 'live'
                      ? 'bg-[#16A34A]/10 text-[#16A34A]'
                      : orderMatchedFreshness.status === 'outdated' ||
                          orderMatchedFreshness.status === 'stale'
                        ? 'bg-[#D97706]/10 text-[#D97706]'
                        : 'bg-[#F3F4F6] text-[#6B7280]'
                  }`}
                >
                  {orderMatchedFreshness.status === 'outdated' ||
                  orderMatchedFreshness.status === 'stale' ? (
                    <AlertTriangle className="w-3.5 h-3.5" strokeWidth={1.75} />
                  ) : (
                    <Radio className="w-3.5 h-3.5" strokeWidth={1.75} />
                  )}
                  {orderMatchedFreshness.label}
                </span>
              </div>
            </div>

            {(orderMatchedFreshness.status === 'outdated' ||
              orderMatchedFreshness.status === 'stale') && (
              <div className="p-3.5 bg-[#D97706]/10 border border-[#D97706]/25 rounded-xl text-[13px] text-[#111827] flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" strokeWidth={1.75} />
                <div>
                  <strong>Delayed AIS Position Notice:</strong> The last automated AIS broadcast for{' '}
                  {orderMatchedVessel.name} was received on{' '}
                  {new Date(orderMatchedVessel.lastAisUpdateAt).toLocaleString()}. Deep-ocean vessels
                  outside coastal terrestrial AIS receivers update intermittently.
                </div>
              </div>
            )}

            {/* Telemetry Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[13px]">
              <div className="p-3.5 bg-[#F7F8FA] border border-[#E5E7EB] rounded-xl">
                <div className="text-[12px] font-semibold text-[#6B7280] flex items-center gap-1.5">
                  <Gauge className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
                  Speed (SOG)
                </div>
                <div className="tabular-nums font-bold text-[#111827] text-[16px] mt-1">
                  {typeof orderMatchedVessel.speedKnots === 'number'
                    ? `${orderMatchedVessel.speedKnots.toFixed(1)} kn`
                    : 'N/A'}
                </div>
              </div>

              <div className="p-3.5 bg-[#F7F8FA] border border-[#E5E7EB] rounded-xl">
                <div className="text-[12px] font-semibold text-[#6B7280] flex items-center gap-1.5">
                  <Compass className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
                  Course / Heading
                </div>
                <div className="tabular-nums font-bold text-[#111827] text-[16px] mt-1">
                  {typeof orderMatchedVessel.courseDeg === 'number'
                    ? `${orderMatchedVessel.courseDeg.toFixed(1)}°`
                    : '—'}
                  {typeof orderMatchedVessel.headingDeg === 'number'
                    ? ` / ${orderMatchedVessel.headingDeg}°`
                    : ''}
                </div>
              </div>

              <div className="p-3.5 bg-[#F7F8FA] border border-[#E5E7EB] rounded-xl">
                <div className="text-[12px] font-semibold text-[#6B7280] flex items-center gap-1.5">
                  <Navigation className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
                  AIS Destination
                </div>
                <div
                  className="tabular-nums font-bold text-[#111827] text-[16px] mt-1 truncate"
                  title={
                    orderMatchedVessel.aisDestination ||
                    orderMatchedVessel.destinationPort ||
                    'Pending'
                  }
                >
                  {orderMatchedVessel.aisDestination ||
                    orderMatchedVessel.destinationPort ||
                    'Pending'}
                </div>
              </div>

              <div className="p-3.5 bg-[#F7F8FA] border border-[#E5E7EB] rounded-xl">
                <div className="text-[12px] font-semibold text-[#6B7280] flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
                  Reported ETA
                </div>
                <div className="tabular-nums font-bold text-[#111827] text-[16px] mt-1">
                  {orderMatchedVessel.etaReported || orderMatchedVessel.etaManual || 'Pending'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
              <div className="p-4 bg-[#F7F8FA] border border-[#E5E7EB] rounded-xl space-y-1">
                <div className="text-[12px] font-semibold text-[#6B7280] flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
                  Live Coordinates &amp; Navigation Status
                </div>
                <div className="tabular-nums text-[#111827] font-semibold">
                  {typeof orderMatchedVessel.latitude === 'number' &&
                  typeof orderMatchedVessel.longitude === 'number'
                    ? `${orderMatchedVessel.latitude.toFixed(4)}°, ${orderMatchedVessel.longitude.toFixed(4)}°`
                    : typeof orderMatchedVessel.manualLatitude === 'number' &&
                        typeof orderMatchedVessel.manualLongitude === 'number'
                      ? `${orderMatchedVessel.manualLatitude.toFixed(4)}°, ${orderMatchedVessel.manualLongitude.toFixed(4)}° (Manual Fix)`
                      : 'Awaiting coordinates'}
                </div>
                <div className="text-[#6B7280]">
                  {orderMatchedTelemetry?.navStatusText ||
                    formatNavigationalStatus(orderMatchedVessel.navStatus)}
                  {orderMatchedVessel.lastAisUpdateAt
                    ? ` · Last AIS: ${new Date(orderMatchedVessel.lastAisUpdateAt).toLocaleString()}`
                    : ''}
                </div>
              </div>

              <div className="p-4 bg-[#F7F8FA] border border-[#E5E7EB] rounded-xl space-y-1">
                <div className="text-[12px] font-semibold text-[#6B7280]">
                  Port Call &amp; Coordinator Status
                </div>
                <div className="font-semibold text-[#111827]">
                  {orderMatchedVessel.originPort
                    ? `Last Port: ${orderMatchedVessel.originPort}`
                    : orderMatchedVessel.manualStatus ||
                      'Carrier schedule monitored by Operations Desk'}
                </div>
                <div className="text-[#6B7280]">
                  {orderMatchedVessel.manualLocationNote ||
                    'When vessels sail outside coastal AIS range, operations coordinators post verified carrier checkpoints here.'}
                </div>
                {orderMatchedVessel.manualUpdatedAt && (
                  <div className="text-[12px] tabular-nums text-[#6B7280]">
                    Posted: {new Date(orderMatchedVessel.manualUpdatedAt).toLocaleString()}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Attribution Notice */}
      <div className="p-4 bg-white border border-[#E5E7EB] rounded-2xl flex items-start gap-3 text-[13px] text-[#6B7280]">
        <ShieldCheck className="w-5 h-5 text-[#6B7280] shrink-0 mt-0.5" strokeWidth={1.75} />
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
          Satellite imagery. AIS positions depend on coastal and satellite receiver coverage; always
          confirm official discharge schedules with your Auzio Traders export coordinator.
        </p>
      </div>
    </div>
  );
}
