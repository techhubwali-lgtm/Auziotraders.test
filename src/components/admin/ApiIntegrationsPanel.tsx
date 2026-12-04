import {
  Activity,
  AlertTriangle,
  Anchor,
  CheckCircle2,
  Coins,
  Edit3,
  ExternalLink,
  KeyRound,
  Loader2,
  MapPin,
  Plus,
  Radio,
  RefreshCw,
  Save,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Ship,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { buildDynamicCurrencyList } from '../../data/currencies';
import { auth } from '../../lib/firebase';
import {
  applyExchangeMargins,
  testExchangeRateApi,
  type ExchangeRateApiTestResult,
} from '../../services/exchangeRateService';
import {
  clearAisServerLogs,
  getVesselFreshness,
  syncAisFilters,
  testAisStreamConnection,
} from '../../services/vesselTrackingService';
import { formatDateTime } from '../../utils/formatters';
import type {
  AisServiceStatusResponse,
  AisTestConnectionResponse,
  ApiIntegrationConfig,
  ExchangeRateCacheDoc,
  ExportOrder,
  LiveExchangeRateState,
  RegisteredVessel,
  UserRole,
} from '../../types/portal';
import { VesselLeafletMap } from '../VesselLeafletMap';

interface ApiIntegrationsPanelProps {
  role: UserRole;
  canEditSettings: boolean;
  canEditLogistics: boolean;
  liveFx: LiveExchangeRateState;
  fxCache: ExchangeRateCacheDoc | null;
  integrationConfig: ApiIntegrationConfig;
  vessels: RegisteredVessel[];
  aisStatus: AisServiceStatusResponse | null;
  orders: ExportOrder[];
  onRefreshFx: () => Promise<void>;
  onSaveFxMargins: (globalMarginPct: number, currencyMargins: Record<string, number>) => Promise<void>;
  onSaveIntegrationConfig: (next: ApiIntegrationConfig) => Promise<void>;
  onSaveVessel: (
    input: Omit<RegisteredVessel, 'id' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onDeleteVessel: (vesselId: string) => Promise<void>;
  onManualVesselUpdate: (params: {
    vessel: RegisteredVessel;
    manualStatus: string;
    manualLocationNote: string;
    etaManual: string;
    manualLatitude?: number | null;
    manualLongitude?: number | null;
  }) => Promise<void>;
  onAssignOrderToVessel: (order: ExportOrder, vessel: RegisteredVessel) => Promise<void>;
  onRefreshAisStatus: () => Promise<void>;
  onPersistLiveAisToFirestore: () => Promise<number>;
  onNotify: (msg: string) => void;
}

type IntegrationSubTab = 'overview' | 'exchange_rates' | 'vessels' | 'logs';

export function ApiIntegrationsPanel({
  canEditSettings,
  canEditLogistics,
  liveFx,
  fxCache,
  integrationConfig,
  vessels,
  aisStatus,
  orders,
  onRefreshFx,
  onSaveFxMargins,
  onSaveIntegrationConfig,
  onSaveVessel,
  onDeleteVessel,
  onManualVesselUpdate,
  onAssignOrderToVessel,
  onRefreshAisStatus,
  onPersistLiveAisToFirestore,
  onNotify,
}: ApiIntegrationsPanelProps) {
  const [subTab, setSubTab] = useState<IntegrationSubTab>('overview');

  // Exchange Rate Test & Margin State
  const [fxTesting, setFxTesting] = useState(false);
  const [fxSyncing, setFxSyncing] = useState(false);
  const [fxTestResult, setFxTestResult] = useState<ExchangeRateApiTestResult | null>(null);
  const [globalMarginInput, setGlobalMarginInput] = useState<number>(
    fxCache?.globalMarginPct ?? liveFx.globalMarginPct ?? 0
  );
  const [customMargins, setCustomMargins] = useState<Record<string, number>>(
    fxCache?.currencyMargins ?? liveFx.currencyMargins ?? {}
  );
  const [newMarginCurrency, setNewMarginCurrency] = useState('GBP');
  const [newMarginPct, setNewMarginPct] = useState('1.5');
  const [fxSearch, setFxSearch] = useState('');
  const [savingMargins, setSavingMargins] = useState(false);

  useEffect(() => {
    if (typeof fxCache?.globalMarginPct === 'number') {
      setGlobalMarginInput(fxCache.globalMarginPct);
    }
    if (fxCache?.currencyMargins) {
      setCustomMargins(fxCache.currencyMargins);
    }
  }, [fxCache?.globalMarginPct, fxCache?.currencyMargins]);

  // AISStream Test & Sync State
  const [aisTesting, setAisTesting] = useState(false);
  const [aisSyncing, setAisSyncing] = useState(false);
  const [aisPersisting, setAisPersisting] = useState(false);
  const [aisTestResult, setAisTestResult] = useState<AisTestConnectionResponse | null>(null);

  // Vessel Registration Form State (UK default destination)
  const [editingVesselId, setEditingVesselId] = useState<string | null>(null);
  const [vName, setVName] = useState('');
  const [vMmsi, setVMmsi] = useState('');
  const [vImo, setVImo] = useState('');
  const [vCallSign, setVCallSign] = useState('');
  const [vCarrier, setVCarrier] = useState('');
  const [vVoyage, setVVoyage] = useState('');
  const [vOrigin, setVOrigin] = useState('Yokohama, Japan');
  const [vDestination, setVDestination] = useState('Southampton, United Kingdom');
  const [vEtaManual, setVEtaManual] = useState('');
  const [vTrackingEnabled, setVTrackingEnabled] = useState(true);
  const [savingVessel, setSavingVessel] = useState(false);

  // Manual Position Update Modal/Form State
  const [manualVessel, setManualVessel] = useState<RegisteredVessel | null>(null);
  const [manualStatus, setManualStatus] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [manualEta, setManualEta] = useState('');
  const [manualLat, setManualLat] = useState('');
  const [manualLon, setManualLon] = useState('');
  const [savingManual, setSavingManual] = useState(false);

  // Shipment Assignment State
  const [assignOrderId, setAssignOrderId] = useState(orders[0]?.id || '');
  const [assignVesselId, setAssignVesselId] = useState(vessels[0]?.id || '');
  const [assigning, setAssigning] = useState(false);

  // Log Filter
  const [logFilter, setLogFilter] = useState<'all' | 'exchange_rate' | 'aisstream'>('all');

  const rawUsdRates = fxCache?.rates || liveFx.rawRates || liveFx.rates || { USD: 1 };
  const jpyRates = fxCache?.jpyRates || liveFx.jpyRates || { JPY: 1 };

  const previewAdjustedRates = useMemo(
    () => applyExchangeMargins(rawUsdRates, globalMarginInput, customMargins),
    [rawUsdRates, globalMarginInput, customMargins]
  );

  const allCurrencies = useMemo(() => {
    const list = buildDynamicCurrencyList(rawUsdRates);
    const q = fxSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (c) =>
        c.code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.symbol.toLowerCase().includes(q)
    );
  }, [rawUsdRates, fxSearch]);

  // Auto-filter logs older than 30 days
  const combinedLogs = useMemo(() => {
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const serverAisLogs = (aisStatus?.errorLogs || []).map((entry, idx) => ({
      id: `srv-ais-${idx}-${entry.timestamp}`,
      provider: 'aisstream' as const,
      level: entry.level,
      message: entry.message,
      timestamp: entry.timestamp,
      source: 'Backend WebSocket',
    }));
    const savedLogs = (integrationConfig.errorLogs || []).map((entry) => ({
      ...entry,
      source: 'Firestore Log',
    }));
    const merged = [...serverAisLogs, ...savedLogs]
      .filter((entry) => {
        const ts = Date.parse(entry.timestamp);
        return Number.isNaN(ts) || ts >= cutoff;
      })
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
    if (logFilter === 'all') return merged;
    return merged.filter((l) => l.provider === logFilter);
  }, [aisStatus?.errorLogs, integrationConfig.errorLogs, logFilter]);

  const getIdToken = async (): Promise<string> => {
    const token = await auth.currentUser?.getIdToken();
    if (!token) {
      throw new Error('Staff authentication token required.');
    }
    return token;
  };

  const appendConfigLog = async (
    provider: 'exchange_rate' | 'aisstream',
    level: 'error' | 'warning' | 'info',
    message: string
  ) => {
    if (!canEditSettings) return;
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const recent = (integrationConfig.errorLogs || []).filter(
      (l) => Number.isNaN(Date.parse(l.timestamp)) || Date.parse(l.timestamp) >= cutoff
    );
    const nextLogs = [
      {
        id: `log-${Date.now().toString(36)}`,
        provider,
        level,
        message,
        timestamp: new Date().toISOString(),
      },
      ...recent,
    ].slice(0, 60);
    try {
      await onSaveIntegrationConfig({
        ...integrationConfig,
        errorLogs: nextLogs,
      });
    } catch {
      // Non-blocking
    }
  };

  const handleTestFx = async () => {
    setFxTesting(true);
    try {
      const token = await getIdToken();
      const res = await testExchangeRateApi(token);
      setFxTestResult(res);
      if (res.ok) {
        onNotify(
          `ExchangeRate-API verified (${res.supportedCount} currencies, USD/JPY ${res.sampleUsdToJpy ?? '—'})`
        );
        await appendConfigLog(
          'exchange_rate',
          'info',
          `Live test succeeded (${res.latencyMs}ms): USD & JPY endpoints OK, ${res.supportedCount} currencies.`
        );
      } else {
        onNotify(res.error || 'ExchangeRate-API test returned an error');
        await appendConfigLog('exchange_rate', 'error', res.error || 'ExchangeRate-API test failed');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Test failed';
      onNotify(msg);
      await appendConfigLog('exchange_rate', 'error', msg);
    } finally {
      setFxTesting(false);
    }
  };

  const handleManualFxSync = async () => {
    setFxSyncing(true);
    try {
      await onRefreshFx();
      onNotify('Live USD & JPY exchange rates synchronized and cached in Firestore.');
    } finally {
      setFxSyncing(false);
    }
  };

  const handleSaveMargins = async () => {
    setSavingMargins(true);
    try {
      await onSaveFxMargins(globalMarginInput, customMargins);
      onNotify('Currency conversion margins saved to Firestore and applied across portal.');
    } finally {
      setSavingMargins(false);
    }
  };

  const handleAddCurrencyMargin = () => {
    const code = newMarginCurrency.trim().toUpperCase();
    const num = Number(newMarginPct);
    if (!/^[A-Z]{3}$/.test(code) || !Number.isFinite(num)) return;
    setCustomMargins((prev) => ({
      ...prev,
      [code]: Math.max(-20, Math.min(25, Number(num.toFixed(2)))),
    }));
  };

  const handleTestAis = async () => {
    setAisTesting(true);
    try {
      const token = await getIdToken();
      const activeMmsis = vessels.filter((v) => v.trackingEnabled).map((v) => v.mmsi);
      const res = await testAisStreamConnection(token, activeMmsis);
      setAisTestResult(res);
      onNotify(res.message);
      await appendConfigLog(
        'aisstream',
        res.ok ? 'info' : 'warning',
        `Test (${res.latencyMs}ms): ${res.message}`
      );
      await onRefreshAisStatus();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AISStream test failed';
      onNotify(msg);
      await appendConfigLog('aisstream', 'error', msg);
    } finally {
      setAisTesting(false);
    }
  };

  const handleSyncAisFilters = async () => {
    setAisSyncing(true);
    try {
      const token = await getIdToken();
      const activeMmsis = vessels.filter((v) => v.trackingEnabled).map((v) => v.mmsi);
      await syncAisFilters(token, {
        enabled: integrationConfig.vesselTrackingEnabled,
        mmsis: activeMmsis,
      });
      await onRefreshAisStatus();
      onNotify(
        activeMmsis.length > 0
          ? `Synced ${activeMmsis.length} vessel MMSI filter(s) with AISStream backend.`
          : 'No active vessel MMSIs registered — AISStream remains safely idle.'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to sync AISStream filters');
    } finally {
      setAisSyncing(false);
    }
  };

  const handlePersistLiveAis = async () => {
    setAisPersisting(true);
    try {
      const updatedCount = await onPersistLiveAisToFirestore();
      onNotify(
        updatedCount > 0
          ? `Saved latest AISStream telemetry for ${updatedCount} vessel(s) into Firestore.`
          : 'All Firestore vessel records are already up to date with server telemetry.'
      );
    } finally {
      setAisPersisting(false);
    }
  };

  const handleToggleIntegration = async (
    key: 'exchangeRateEnabled' | 'vesselTrackingEnabled' | 'commercialDisplayConfirmed',
    value: boolean
  ) => {
    const nextConfig: ApiIntegrationConfig = {
      ...integrationConfig,
      [key]: value,
    };
    await onSaveIntegrationConfig(nextConfig);
    if (key === 'vesselTrackingEnabled') {
      try {
        const token = await getIdToken();
        const activeMmsis = vessels.filter((v) => v.trackingEnabled).map((v) => v.mmsi);
        await syncAisFilters(token, { enabled: value, mmsis: activeMmsis });
        await onRefreshAisStatus();
      } catch {
        // ignore if not configured
      }
    }
    onNotify('API integration settings updated.');
  };

  const resetVesselForm = () => {
    setEditingVesselId(null);
    setVName('');
    setVMmsi('');
    setVImo('');
    setVCallSign('');
    setVCarrier('');
    setVVoyage('');
    setVOrigin('Yokohama, Japan');
    setVDestination('Southampton, United Kingdom');
    setVEtaManual('');
    setVTrackingEnabled(true);
  };

  const startEditVessel = (v: RegisteredVessel) => {
    setEditingVesselId(v.id);
    setVName(v.name);
    setVMmsi(v.mmsi);
    setVImo(v.imo);
    setVCallSign(v.callSign);
    setVCarrier(v.carrier);
    setVVoyage(v.voyageNumber);
    setVOrigin(v.originPort);
    setVDestination(v.destinationPort);
    setVEtaManual(v.etaManual);
    setVTrackingEnabled(v.trackingEnabled);
  };

  const handleSubmitVessel = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanMmsi = vMmsi.replace(/\D/g, '');
    if (!/^\d{9}$/.test(cleanMmsi)) {
      onNotify('MMSI must be exactly 9 numeric digits.');
      return;
    }
    setSavingVessel(true);
    try {
      const existing = editingVesselId ? vessels.find((v) => v.id === editingVesselId) : undefined;
      await onSaveVessel(
        {
          name: vName.trim(),
          mmsi: cleanMmsi,
          imo: vImo.replace(/\D/g, ''),
          callSign: vCallSign.trim().toUpperCase(),
          carrier: vCarrier.trim(),
          voyageNumber: vVoyage.trim(),
          originPort: vOrigin.trim(),
          destinationPort: vDestination.trim(),
          etaReported: existing?.etaReported || '',
          etaManual: vEtaManual.trim(),
          latitude: existing?.latitude ?? null,
          longitude: existing?.longitude ?? null,
          speedKnots: existing?.speedKnots ?? null,
          courseDeg: existing?.courseDeg ?? null,
          headingDeg: existing?.headingDeg ?? null,
          navStatus: existing?.navStatus ?? null,
          aisDestination: existing?.aisDestination || '',
          lastAisUpdateAt: existing?.lastAisUpdateAt || '',
          manualStatus: existing?.manualStatus || '',
          manualLocationNote: existing?.manualLocationNote || '',
          manualLatitude: existing?.manualLatitude ?? null,
          manualLongitude: existing?.manualLongitude ?? null,
          manualUpdatedAt: existing?.manualUpdatedAt || '',
          trackingEnabled: vTrackingEnabled,
        },
        editingVesselId || undefined
      );
      resetVesselForm();
      onNotify(
        editingVesselId
          ? 'Vessel updated and MMSI filter synced.'
          : 'Vessel registered for AISStream tracking.'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save vessel');
    } finally {
      setSavingVessel(false);
    }
  };

  const openManualUpdate = (v: RegisteredVessel) => {
    setManualVessel(v);
    setManualStatus(v.manualStatus || 'In Transit — Deep Ocean');
    setManualNote(v.manualLocationNote || '');
    setManualEta(v.etaManual || '');
    setManualLat(typeof v.manualLatitude === 'number' ? String(v.manualLatitude) : '');
    setManualLon(typeof v.manualLongitude === 'number' ? String(v.manualLongitude) : '');
  };

  const handleSaveManualUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualVessel) return;
    setSavingManual(true);
    try {
      const latNum = manualLat.trim() ? Number(manualLat) : null;
      const lonNum = manualLon.trim() ? Number(manualLon) : null;
      await onManualVesselUpdate({
        vessel: manualVessel,
        manualStatus,
        manualLocationNote: manualNote,
        etaManual: manualEta,
        manualLatitude: latNum !== null && Number.isFinite(latNum) ? latNum : null,
        manualLongitude: lonNum !== null && Number.isFinite(lonNum) ? lonNum : null,
      });
      setManualVessel(null);
      onNotify(`Manual checkpoint saved for ${manualVessel.name}.`);
    } finally {
      setSavingManual(false);
    }
  };

  const handleAssignShipment = async () => {
    const order = orders.find((o) => o.id === assignOrderId);
    const vessel = vessels.find((v) => v.id === assignVesselId);
    if (!order || !vessel) {
      onNotify('Please select both an Export Order and a Registered Vessel.');
      return;
    }
    setAssigning(true);
    try {
      await onAssignOrderToVessel(order, vessel);
      onNotify(`Assigned ${order.orderNumber} (${order.vehicleTitle}) to ${vessel.name}.`);
    } finally {
      setAssigning(false);
    }
  };

  const handleClearLogs = async () => {
    try {
      const token = await getIdToken();
      await clearAisServerLogs(token);
      if (canEditSettings) {
        await onSaveIntegrationConfig({ ...integrationConfig, errorLogs: [] });
      }
      await onRefreshAisStatus();
      onNotify('API integration logs cleared.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to clear logs');
    }
  };

  const aisWithBackoff = aisStatus as (AisServiceStatusResponse & {
    stoppedAfterFailures?: boolean;
    ownerAlert?: string | null;
    consecutiveFailures?: number;
  }) | null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h2 className="auzio-h2 text-[#111827] flex items-center gap-2.5">
          <Activity className="w-5 h-5 text-[#C8102E]" strokeWidth={1.75} />
          <span>API Integrations &amp; Telemetry</span>
        </h2>
        <p className="text-[14px] text-[#6B7280] mt-1">
          Live ExchangeRate-API (24h Firestore cache), AISStream vessel tracking with 1m/2m/4m/8m backoff, and 30-day auto-purged logs.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Vertical Left Tabs */}
        <nav
          aria-label="API integration sections"
          className="lg:col-span-3 auzio-card p-2 space-y-1 lg:sticky lg:top-24"
        >
          {(
            [
              { id: 'overview', label: 'Status & Keys' },
              { id: 'exchange_rates', label: 'Exchange Rates & Margins' },
              { id: 'vessels', label: `Vessels (${vessels.length})` },
              { id: 'logs', label: `Error Logs (${combinedLogs.length})` },
            ] as const
          ).map((tab) => {
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`w-full h-10 flex items-center justify-between px-3 rounded-lg text-[14px] transition-colors cursor-pointer border-l-[3px] ${
                  active
                    ? 'border-[#C8102E] bg-[#F7F8FA] text-[#0B1B33] font-semibold'
                    : 'border-transparent text-[#6B7280] hover:bg-[#F7F8FA] hover:text-[#111827] font-medium'
                }`}
              >
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="lg:col-span-9 space-y-6 min-w-0">

      {/* Owner Alert Banner if AISStream halted after 5 consecutive failures */}
      {aisWithBackoff?.stoppedAfterFailures && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
            <div>
              <div className="text-[14px] font-bold text-[#DC2626]">
                Owner Alert: AISStream Reconnect Paused After 5 Consecutive Failures
              </div>
              <p className="text-[12px] text-[#111827] mt-0.5">
                {aisWithBackoff.ownerAlert ||
                  'AISStream WebSocket stopped retrying to prevent server overload. Verify AISSTREAM_API_KEY in server environment secrets, then click Sync MMSI Filters to resume.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSyncAisFilters}
            disabled={aisSyncing}
            className="auzio-btn-primary h-9 px-3 text-[12px] shrink-0"
          >
            Retry Connection
          </button>
        </div>
      )}

      {/* SUB-TAB 1: OVERVIEW */}
      {subTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* ExchangeRate-API Card */}
            <div className="auzio-card p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-[#16A34A]">
                    <Coins className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-[16px] font-semibold text-[#111827]">
                      ExchangeRate-API (24h Cache)
                    </h3>
                    <p className="text-[12px] text-[#6B7280]">
                      Base USD · Supports GBP, JPY, USD, PKR, KES + 160 ISO codes
                    </p>
                  </div>
                </div>

                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[12px] font-semibold rounded-lg ${
                    liveFx.ok
                      ? 'bg-emerald-50 text-[#16A34A] border border-emerald-200'
                      : 'bg-red-50 text-[#DC2626] border border-red-200'
                  }`}
                >
                  {liveFx.ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                  {liveFx.ok ? (liveFx.stale ? 'Cached Fallback' : 'Connected') : 'Unavailable'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 text-[12px] bg-[#F7F8FA] p-3.5 rounded-lg border border-[#E5E7EB]">
                <div>
                  <div className="text-[#6B7280] font-medium">Authentication</div>
                  <div className="font-semibold text-[#111827] mt-0.5">Open Feed (No Key Required)</div>
                </div>
                <div>
                  <div className="text-[#6B7280] font-medium">Imported Currencies</div>
                  <div className="font-bold text-[#111827] mt-0.5 tabular-nums">
                    {Object.keys(rawUsdRates).length} ISO 4217 codes
                  </div>
                </div>
                <div>
                  <div className="text-[#6B7280] font-medium">Last Successful Sync</div>
                  <div className="text-[#111827] font-medium mt-0.5 tabular-nums">
                    {fxCache?.updatedAt || liveFx.updatedAt
                      ? formatDateTime(fxCache?.updatedAt || liveFx.updatedAt || '')
                      : 'Pending'}
                  </div>
                </div>
                <div>
                  <div className="text-[#6B7280] font-medium">Active Global Margin</div>
                  <div className="font-bold text-[#C8102E] mt-0.5 tabular-nums">
                    {(fxCache?.globalMarginPct ?? 0) >= 0 ? '+' : ''}
                    {fxCache?.globalMarginPct ?? 0}% ({Object.keys(fxCache?.currencyMargins || {}).length} overrides)
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between py-2 border-t border-[#E5E7EB] text-[13px]">
                <span className="font-medium text-[#111827]">Auto-Sync 24h Exchange Rates</span>
                <button
                  type="button"
                  disabled={!canEditSettings}
                  onClick={() =>
                    handleToggleIntegration(
                      'exchangeRateEnabled',
                      !integrationConfig.exchangeRateEnabled
                    )
                  }
                  className={`px-3 py-1 rounded-lg text-[12px] font-semibold cursor-pointer disabled:opacity-50 ${
                    integrationConfig.exchangeRateEnabled
                      ? 'bg-[#16A34A] text-white'
                      : 'bg-slate-200 text-[#111827]'
                  }`}
                >
                  {integrationConfig.exchangeRateEnabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleTestFx}
                  disabled={fxTesting}
                  className="auzio-btn-primary bg-[#0B1B33] hover:bg-[#13294B] h-9 px-3.5 text-[12px]"
                >
                  {fxTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
                  Test Connection
                </button>
                <button
                  type="button"
                  onClick={handleManualFxSync}
                  disabled={fxSyncing}
                  className="auzio-btn-secondary h-9 px-3.5 text-[12px]"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${fxSyncing ? 'animate-spin' : ''}`} />
                  Sync &amp; Cache Now
                </button>
                <a
                  href="https://www.exchangerate-api.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ml-auto inline-flex items-center gap-1 text-[12px] font-medium text-[#6B7280] hover:text-[#C8102E] underline"
                >
                  ExchangeRate-API
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              {fxTestResult && (
                <div
                  className={`p-3 rounded-lg border text-[12px] ${
                    fxTestResult.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      : 'bg-red-50 border-red-200 text-red-950'
                  }`}
                >
                  <div className="font-bold tabular-nums">
                    {fxTestResult.ok ? 'Live Connection Passed' : 'Connection Test Failed'} (
                    {fxTestResult.latencyMs} ms)
                  </div>
                  <div className="mt-1 tabular-nums">
                    USD Endpoint: {fxTestResult.usdEndpointOk ? 'OK' : 'FAIL'} · JPY Endpoint:{' '}
                    {fxTestResult.jpyEndpointOk ? 'OK' : 'FAIL'} · Currencies: {fxTestResult.supportedCount}
                  </div>
                  {fxTestResult.error && <div className="mt-1 text-[#DC2626]">{fxTestResult.error}</div>}
                </div>
              )}
            </div>

            {/* AISStream Card */}
            <div className="auzio-card p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center text-[#C8102E]">
                    <Radio className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-[16px] font-semibold text-[#111827]">
                      AISStream Vessel Telemetry
                    </h3>
                    <p className="text-[12px] text-[#6B7280]">
                      Backoff: 1m → 2m → 4m → 8m (stops after 5 failures) · Poll check every 3.5h
                    </p>
                  </div>
                </div>

                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[12px] font-semibold rounded-lg ${
                    aisStatus?.connected
                      ? 'bg-emerald-50 text-[#16A34A] border border-emerald-200'
                      : aisWithBackoff?.stoppedAfterFailures
                        ? 'bg-red-50 text-[#DC2626] border border-red-200'
                        : 'bg-amber-50 text-[#D97706] border border-amber-200'
                  }`}
                >
                  {aisStatus?.connected ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  )}
                  {aisStatus?.state === 'connected'
                    ? 'WebSocket Live'
                    : aisStatus?.state === 'idle_no_vessels'
                      ? 'Ready (Add MMSI)'
                      : aisStatus?.state === 'unconfigured'
                        ? 'Key Missing'
                        : aisStatus?.state === 'disabled'
                          ? 'Disabled'
                          : aisStatus?.state || 'Checking...'}
                </span>
              </div>

              <div className="p-3.5 rounded-lg bg-[#F7F8FA] border border-[#E5E7EB] space-y-1.5 text-[12px]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#111827] flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-[#C8102E]" />
                    Server Environment Secrets (Never Exposed to Browser)
                  </span>
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                      aisStatus?.configured
                        ? 'bg-emerald-100 text-[#16A34A]'
                        : 'bg-red-100 text-[#DC2626]'
                    }`}
                  >
                    {aisStatus?.configured ? 'Configured (Masked)' : 'Not Configured'}
                  </span>
                </div>
                <p className="text-[#6B7280]">
                  <code>AISSTREAM_API_KEY</code> and <code>GEMINI_API_KEY</code> live strictly in server environment variables. Keys are never displayed or stored in Firestore.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 text-[12px]">
                <div className="p-2.5 bg-[#F7F8FA] rounded-lg border border-[#E5E7EB]">
                  <div className="text-[#6B7280] font-medium">Subscribed MMSIs</div>
                  <div className="font-bold text-[#111827] mt-0.5 tabular-nums">
                    {aisStatus?.subscribedMmsis.length ?? 0} active vessel(s)
                  </div>
                </div>
                <div className="p-2.5 bg-[#F7F8FA] rounded-lg border border-[#E5E7EB]">
                  <div className="text-[#6B7280] font-medium">Last AIS Message</div>
                  <div className="text-[#111827] font-medium mt-0.5 tabular-nums">
                    {aisStatus?.lastMessageAt
                      ? formatDateTime(aisStatus.lastMessageAt)
                      : 'Awaiting broadcast'}
                  </div>
                </div>
              </div>

              <div className="space-y-2 py-2 border-t border-[#E5E7EB] text-[13px]">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[#111827]">Enable Live AISStream Tracking</span>
                  <button
                    type="button"
                    disabled={!canEditSettings}
                    onClick={() =>
                      handleToggleIntegration(
                        'vesselTrackingEnabled',
                        !integrationConfig.vesselTrackingEnabled
                      )
                    }
                    className={`px-3 py-1 rounded-lg text-[12px] font-semibold cursor-pointer disabled:opacity-50 ${
                      integrationConfig.vesselTrackingEnabled
                        ? 'bg-[#16A34A] text-white'
                        : 'bg-slate-200 text-[#111827]'
                    }`}
                  >
                    {integrationConfig.vesselTrackingEnabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                <label className="flex items-start gap-2 pt-1 text-[12px] text-[#6B7280] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={integrationConfig.commercialDisplayConfirmed}
                    disabled={!canEditSettings}
                    onChange={(e) =>
                      handleToggleIntegration('commercialDisplayConfirmed', e.target.checked)
                    }
                    className="mt-0.5 rounded border-slate-300 accent-[#C8102E]"
                  />
                  <span>
                    Confirm your AISStream plan permits commercial customer portal display before enabling public tracking.
                  </span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleTestAis}
                  disabled={aisTesting}
                  className="auzio-btn-primary bg-[#0B1B33] hover:bg-[#13294B] h-9 px-3.5 text-[12px]"
                >
                  {aisTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Radio className="w-3.5 h-3.5" />}
                  Test Connection
                </button>
                <button
                  type="button"
                  onClick={handleSyncAisFilters}
                  disabled={aisSyncing}
                  className="auzio-btn-secondary h-9 px-3.5 text-[12px]"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${aisSyncing ? 'animate-spin' : ''}`} />
                  Sync MMSI Filters
                </button>
                <button
                  type="button"
                  onClick={handlePersistLiveAis}
                  disabled={aisPersisting}
                  className="auzio-btn-secondary h-9 px-3.5 text-[12px]"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save AIS to DB
                </button>
              </div>

              {aisTestResult && (
                <div
                  className={`p-3 rounded-lg border text-[12px] ${
                    aisTestResult.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      : 'bg-red-50 border-red-200 text-red-950'
                  }`}
                >
                  <div className="font-bold tabular-nums">
                    {aisTestResult.ok ? 'AISStream Handshake Verified' : 'AISStream Check Result'} (
                    {aisTestResult.latencyMs} ms)
                  </div>
                  <p className="mt-1">{aisTestResult.message}</p>
                </div>
              )}
            </div>
          </div>

          <div className="p-4 bg-[#0B1B33] text-slate-100 rounded-xl flex items-start gap-3 text-[12px]">
            <Server className="w-5 h-5 text-[#C8102E] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-semibold text-white text-[14px]">
                Container &amp; Vessel Tracking Architecture
              </div>
              <p className="text-slate-300 leading-relaxed">
                AISStream tracks vessels via real 9-digit MMSI numbers. For container shipments (40ft HC / Ro-Ro), use the Logistics module to look up container/B/L updates and record carrier milestones. Error logs older than 30 days are purged automatically.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: EXCHANGE RATES & MARGINS */}
      {subTab === 'exchange_rates' && (
        <div className="auzio-card p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E7EB] pb-4">
            <div>
              <h3 className="text-[18px] font-semibold text-[#111827]">
                Currency Conversion Margins &amp; 24h Cache
              </h3>
              <p className="text-[12px] text-[#6B7280] mt-0.5">
                Confirmed Proforma Invoices and Export Orders keep their locked FX snapshot at issue time.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSaveMargins}
              disabled={!canEditSettings || savingMargins}
              className="auzio-btn-primary"
            >
              {savingMargins ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save Margins
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 bg-[#F7F8FA] border border-[#E5E7EB] rounded-xl space-y-2">
              <label className="text-[12px] font-semibold text-[#111827] block">
                Global Default Margin (%)
              </label>
              <input
                type="number"
                step="0.1"
                min={-20}
                max={25}
                value={globalMarginInput}
                disabled={!canEditSettings}
                onChange={(e) => setGlobalMarginInput(Number(e.target.value) || 0)}
                className="auzio-input w-full tabular-nums"
              />
              <p className="text-[12px] text-[#6B7280]">
                Applied to non-USD currencies unless overridden.
              </p>
            </div>

            <div className="md:col-span-2 p-4 bg-[#F7F8FA] border border-[#E5E7EB] rounded-xl space-y-3">
              <div className="text-[12px] font-semibold text-[#111827]">
                Per-Currency Margin Overrides (%)
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  aria-label="Select currency for custom margin"
                  value={newMarginCurrency}
                  onChange={(e) => setNewMarginCurrency(e.target.value)}
                  disabled={!canEditSettings}
                  className="auzio-input w-56"
                >
                  {buildDynamicCurrencyList(rawUsdRates)
                    .filter((c) => c.code !== 'USD')
                    .map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} ({c.symbol}) — {c.name}
                      </option>
                    ))}
                </select>
                <input
                  type="number"
                  step="0.1"
                  min={-20}
                  max={25}
                  value={newMarginPct}
                  onChange={(e) => setNewMarginPct(e.target.value)}
                  placeholder="Margin %"
                  className="auzio-input w-28 tabular-nums"
                />
                <button
                  type="button"
                  disabled={!canEditSettings}
                  onClick={handleAddCurrencyMargin}
                  className="auzio-btn-primary bg-[#0B1B33] hover:bg-[#13294B]"
                >
                  <Plus className="w-4 h-4" />
                  Add Override
                </button>
              </div>

              {Object.keys(customMargins).length === 0 ? (
                <p className="text-[12px] text-[#6B7280]">
                  No per-currency overrides configured. Global margin ({globalMarginInput}%) applies.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {Object.entries(customMargins).map(([code, pct]) => (
                    <div
                      key={code}
                      className="inline-flex items-center gap-2 px-2.5 py-1 bg-white border border-[#E5E7EB] rounded-lg text-[12px] tabular-nums"
                    >
                      <span className="font-bold text-[#111827]">{code}</span>
                      <span className="text-[#C8102E] font-semibold">
                        {pct >= 0 ? `+${pct}%` : `${pct}%`}
                      </span>
                      {canEditSettings && (
                        <button
                          type="button"
                          onClick={() =>
                            setCustomMargins((prev) => {
                              const next = { ...prev };
                              delete next[code];
                              return next;
                            })
                          }
                          className="text-[#6B7280] hover:text-[#DC2626] cursor-pointer"
                        >
                          &times;
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={fxSearch}
                onChange={(e) => setFxSearch(e.target.value)}
                placeholder="Filter currencies..."
                className="auzio-input w-full pl-9"
              />
            </div>

            <div className="overflow-x-auto border border-[#E5E7EB] rounded-xl max-h-[420px]">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-[#F7F8FA] text-[#6B7280] sticky top-0 border-b border-[#E5E7EB] text-[12px]">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Currency</th>
                    <th className="px-4 py-2.5 font-semibold">Symbol</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Raw (1 USD)</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Margin</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Portal Rate (1 USD)</th>
                    <th className="px-4 py-2.5 font-semibold text-right">JPY Base (1 JPY)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB] tabular-nums">
                  {allCurrencies.map((cur) => {
                    const raw = rawUsdRates[cur.code];
                    const adjusted = previewAdjustedRates[cur.code];
                    const jpyRate = jpyRates[cur.code];
                    const margin =
                      cur.code === 'USD' ? 0 : customMargins[cur.code] ?? globalMarginInput;
                    return (
                      <tr key={cur.code} className="hover:bg-[#F7F8FA]">
                        <td className="px-4 py-2.5">
                          <span className="font-bold text-[#111827]">{cur.code}</span>{' '}
                          <span className="text-[#6B7280] text-[12px]">{cur.name}</span>
                        </td>
                        <td className="px-4 py-2.5 text-[#111827]">{cur.symbol}</td>
                        <td className="px-4 py-2.5 text-right text-[#111827]">
                          {typeof raw === 'number' ? raw.toFixed(4) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right text-[#C8102E] font-medium">
                          {cur.code === 'USD' ? '0%' : `${margin >= 0 ? '+' : ''}${margin}%`}
                        </td>
                        <td className="px-4 py-2.5 font-bold text-right text-[#111827]">
                          {typeof adjusted === 'number' ? adjusted.toFixed(4) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right text-[#6B7280]">
                          {typeof jpyRate === 'number' ? jpyRate.toFixed(5) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: VESSELS */}
      {subTab === 'vessels' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 auzio-card p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-3">
                <h3 className="text-[16px] font-semibold text-[#111827] flex items-center gap-2">
                  <Ship className="w-4 h-4 text-[#C8102E]" />
                  {editingVesselId ? 'Edit Registered Vessel' : 'Register Export Vessel'}
                </h3>
                {editingVesselId && (
                  <button
                    type="button"
                    onClick={resetVesselForm}
                    className="text-[12px] text-[#6B7280] hover:text-[#111827] cursor-pointer"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>

              <form onSubmit={handleSubmitVessel} className="space-y-3 text-[12px]">
                <div className="grid grid-cols-2 gap-3">
                  <div className="col-span-2">
                    <label className="font-semibold text-[#111827] block mb-1">Vessel Name *</label>
                    <input
                      type="text"
                      required
                      value={vName}
                      onChange={(e) => setVName(e.target.value)}
                      placeholder="Enter real vessel name"
                      className="auzio-input w-full"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#111827] block mb-1">9-Digit MMSI *</label>
                    <input
                      type="text"
                      required
                      maxLength={9}
                      value={vMmsi}
                      onChange={(e) => setVMmsi(e.target.value.replace(/\D/g, ''))}
                      placeholder="9 digits"
                      className="auzio-input w-full tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#111827] block mb-1">IMO Number</label>
                    <input
                      type="text"
                      maxLength={10}
                      value={vImo}
                      onChange={(e) => setVImo(e.target.value.replace(/\D/g, ''))}
                      placeholder="7 digits"
                      className="auzio-input w-full tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#111827] block mb-1">Carrier Line</label>
                    <input
                      type="text"
                      value={vCarrier}
                      onChange={(e) => setVCarrier(e.target.value)}
                      placeholder="NYK / MOL / Höegh"
                      className="auzio-input w-full"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#111827] block mb-1">Voyage #</label>
                    <input
                      type="text"
                      value={vVoyage}
                      onChange={(e) => setVVoyage(e.target.value)}
                      placeholder="Voyage reference"
                      className="auzio-input w-full"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#111827] block mb-1">Origin Port</label>
                    <input
                      type="text"
                      value={vOrigin}
                      onChange={(e) => setVOrigin(e.target.value)}
                      className="auzio-input w-full"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#111827] block mb-1">Destination Port</label>
                    <input
                      type="text"
                      value={vDestination}
                      onChange={(e) => setVDestination(e.target.value)}
                      className="auzio-input w-full"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#111827] block mb-1">Call Sign</label>
                    <input
                      type="text"
                      value={vCallSign}
                      onChange={(e) => setVCallSign(e.target.value)}
                      placeholder="Optional"
                      className="auzio-input w-full uppercase"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#111827] block mb-1">Scheduled ETA</label>
                    <input
                      type="date"
                      value={vEtaManual}
                      onChange={(e) => setVEtaManual(e.target.value)}
                      className="auzio-input w-full"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-[12px] text-[#111827] cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={vTrackingEnabled}
                    onChange={(e) => setVTrackingEnabled(e.target.checked)}
                    className="accent-[#C8102E]"
                  />
                  Include MMSI in active AISStream filter list
                </label>

                <button
                  type="submit"
                  disabled={!canEditLogistics || savingVessel}
                  className="auzio-btn-primary bg-[#0B1B33] hover:bg-[#13294B] w-full"
                >
                  {savingVessel ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  {editingVesselId ? 'Update Vessel Record' : 'Register Vessel & Subscribe MMSI'}
                </button>
              </form>

              <div className="pt-4 border-t border-[#E5E7EB] space-y-3">
                <h4 className="text-[13px] font-semibold text-[#111827] flex items-center gap-1.5">
                  <Anchor className="w-4 h-4 text-[#C8102E]" />
                  Assign Export Order to Vessel
                </h4>
                <div className="space-y-2">
                  <select
                    value={assignOrderId}
                    onChange={(e) => setAssignOrderId(e.target.value)}
                    className="auzio-input w-full"
                  >
                    <option value="">Select Export Order...</option>
                    {orders.map((ord) => (
                      <option key={ord.id} value={ord.id}>
                        {ord.orderNumber} — {ord.vehicleTitle} ({ord.customerName})
                      </option>
                    ))}
                  </select>
                  <select
                    value={assignVesselId}
                    onChange={(e) => setAssignVesselId(e.target.value)}
                    className="auzio-input w-full"
                  >
                    <option value="">Select Registered Vessel...</option>
                    {vessels.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} (MMSI {v.mmsi}) → {v.destinationPort}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!canEditLogistics || assigning || !assignOrderId || !assignVesselId}
                    onClick={handleAssignShipment}
                    className="auzio-btn-primary w-full"
                  >
                    {assigning ? 'Assigning...' : 'Assign Order to Vessel'}
                  </button>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 space-y-4">
              <VesselLeafletMap vessels={vessels} heightClass="h-[310px]" />

              <div className="auzio-card overflow-hidden">
                <div className="px-4 py-3 bg-[#F7F8FA] border-b border-[#E5E7EB] flex items-center justify-between text-[13px] font-semibold text-[#111827]">
                  <span>Registered Vessels Roster ({vessels.length})</span>
                  <button
                    type="button"
                    onClick={handlePersistLiveAis}
                    disabled={aisPersisting}
                    className="text-[#C8102E] hover:underline font-semibold text-[12px] cursor-pointer"
                  >
                    {aisPersisting ? 'Saving...' : 'Sync Live Positions to DB'}
                  </button>
                </div>

                {vessels.length === 0 ? (
                  <div className="p-6 text-center text-[13px] text-[#6B7280]">
                    No vessels registered yet. Use the form on the left to add a real vessel and 9-digit MMSI.
                  </div>
                ) : (
                  <div className="divide-y divide-[#E5E7EB]">
                    {vessels.map((v) => {
                      const freshness = getVesselFreshness(v);
                      const assignedCount = orders.filter(
                        (o) => o.vesselId === v.id || o.vesselMmsi === v.mmsi
                      ).length;
                      return (
                        <div key={v.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[12px]">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-[#111827] text-[14px]">{v.name}</span>
                              <span className="px-2 py-0.5 bg-[#F7F8FA] border border-[#E5E7EB] rounded tabular-nums font-medium">
                                MMSI {v.mmsi}
                              </span>
                              {v.imo && <span className="text-[#6B7280] tabular-nums">IMO {v.imo}</span>}
                            </div>
                            <div className="text-[#6B7280]">
                              {v.originPort || 'Japan'} → {v.aisDestination || v.destinationPort || 'TBD'} ·{' '}
                              <strong className="text-[#111827]">{assignedCount}</strong> assigned shipment(s)
                            </div>
                            <div className="text-[#6B7280] flex flex-wrap gap-3 tabular-nums">
                              <span>Signal: {freshness.label}</span>
                              {typeof v.latitude === 'number' && typeof v.longitude === 'number' && (
                                <span>
                                  Pos: {v.latitude.toFixed(3)}, {v.longitude.toFixed(3)}
                                </span>
                              )}
                              {typeof v.speedKnots === 'number' && <span>{v.speedKnots} kn</span>}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={!canEditLogistics}
                              onClick={() => openManualUpdate(v)}
                              className="auzio-btn-secondary h-8 px-2.5 text-[12px]"
                            >
                              <MapPin className="w-3.5 h-3.5" />
                              Manual Update
                            </button>
                            <button
                              type="button"
                              disabled={!canEditLogistics}
                              onClick={() => startEditVessel(v)}
                              className="p-1.5 text-[#6B7280] hover:text-[#111827] bg-[#F7F8FA] border border-[#E5E7EB] rounded-lg cursor-pointer"
                              title="Edit vessel"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={!canEditLogistics}
                              onClick={() => onDeleteVessel(v.id)}
                              className="p-1.5 text-[#DC2626] bg-red-50 hover:bg-red-100 rounded-lg cursor-pointer"
                              title="Archive vessel"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {manualVessel && (
            <div className="fixed inset-0 z-50 bg-[#0B1B33]/60 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white border border-[#E5E7EB] rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl">
                <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-3">
                  <div>
                    <h3 className="text-[16px] font-semibold text-[#111827]">
                      Manual Position Update — {manualVessel.name}
                    </h3>
                    <p className="text-[12px] text-[#6B7280]">
                      Use when deep-ocean AIS coverage is temporarily unavailable.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setManualVessel(null)}
                    className="text-[#6B7280] hover:text-[#111827] text-lg cursor-pointer"
                  >
                    &times;
                  </button>
                </div>

                <form onSubmit={handleSaveManualUpdate} className="space-y-3 text-[12px]">
                  <div>
                    <label className="font-semibold text-[#111827] block mb-1">Current Status *</label>
                    <input
                      type="text"
                      required
                      value={manualStatus}
                      onChange={(e) => setManualStatus(e.target.value)}
                      placeholder="e.g. Departed Singapore Transshipment Hub"
                      className="auzio-input w-full"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#111827] block mb-1">Carrier Location Note</label>
                    <textarea
                      rows={3}
                      value={manualNote}
                      onChange={(e) => setManualNote(e.target.value)}
                      placeholder="Carrier confirmed vessel schedule for Southampton berth."
                      className="auzio-input w-full"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="font-semibold text-[#111827] block mb-1">Manual ETA</label>
                      <input
                        type="date"
                        value={manualEta}
                        onChange={(e) => setManualEta(e.target.value)}
                        className="auzio-input w-full"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-[#111827] block mb-1">Lat (Opt)</label>
                      <input
                        type="number"
                        step="0.0001"
                        min={-90}
                        max={90}
                        value={manualLat}
                        onChange={(e) => setManualLat(e.target.value)}
                        className="auzio-input w-full tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-[#111827] block mb-1">Lon (Opt)</label>
                      <input
                        type="number"
                        step="0.0001"
                        min={-180}
                        max={180}
                        value={manualLon}
                        onChange={(e) => setManualLon(e.target.value)}
                        className="auzio-input w-full tabular-nums"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setManualVessel(null)}
                      className="auzio-btn-secondary"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingManual}
                      className="auzio-btn-primary"
                    >
                      {savingManual ? 'Saving...' : 'Save Manual Update'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 4: ERROR LOGS (30-day retention) */}
      {subTab === 'logs' && (
        <div className="auzio-card overflow-hidden">
          <div className="px-5 py-4 bg-[#F7F8FA] border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#C8102E]" />
              <span className="text-[16px] font-semibold text-[#111827]">
                API Diagnostics &amp; Error Logs (Auto-Purged After 30 Days)
              </span>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={logFilter}
                onChange={(e) => setLogFilter(e.target.value as typeof logFilter)}
                className="auzio-input h-9 text-[12px]"
              >
                <option value="all">All Providers</option>
                <option value="exchange_rate">ExchangeRate-API</option>
                <option value="aisstream">AISStream</option>
              </select>
              <button
                type="button"
                onClick={handleClearLogs}
                className="auzio-btn-danger h-9 px-3 text-[12px]"
              >
                Clear Diagnostic Logs
              </button>
            </div>
          </div>

          {combinedLogs.length === 0 ? (
            <div className="p-10 text-center text-[13px] text-[#6B7280] space-y-1">
              <ShieldCheck className="w-7 h-7 text-[#16A34A] mx-auto" />
              <div className="font-semibold text-[#111827]">No integration errors recorded</div>
              <p className="text-[12px]">Connection tests, backoff retries, and sync events appear here.</p>
            </div>
          ) : (
            <div className="divide-y divide-[#E5E7EB] max-h-[480px] overflow-y-auto">
              {combinedLogs.map((entry) => (
                <div key={entry.id} className="px-5 py-3 flex items-start justify-between gap-4 text-[12px]">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2 py-0.5 text-[11px] font-semibold uppercase rounded ${
                          entry.level === 'error'
                            ? 'bg-red-100 text-[#DC2626]'
                            : entry.level === 'warning'
                              ? 'bg-amber-100 text-[#D97706]'
                              : 'bg-emerald-100 text-[#16A34A]'
                        }`}
                      >
                        {entry.level}
                      </span>
                      <span className="font-semibold text-[#111827] uppercase">{entry.provider}</span>
                      <span className="text-[#6B7280]">({entry.source})</span>
                    </div>
                    <p className="text-[#111827]">{entry.message}</p>
                  </div>
                  <span className="text-[#6B7280] shrink-0 tabular-nums">
                    {formatDateTime(entry.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
        </div>
      </div>
    </div>
  );
}
