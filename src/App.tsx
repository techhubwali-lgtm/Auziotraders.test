import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { CheckCircle2, GitCompare, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminVehicleModal } from './components/AdminVehicleModal';
import { ComparisonModal } from './components/ComparisonModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FloatingUtilities } from './components/FloatingUtilities';
import { Footer } from './components/Footer';
import { LegalPolicyModal, type LegalPolicyType } from './components/LegalPolicyModal';
import { Navbar } from './components/Navbar';
import { ProformaInvoiceModal } from './components/ProformaInvoiceModal';
import { QuickQuoteModal } from './components/QuickQuoteModal';
import { UniversalLoginModal } from './components/UniversalLoginModal';
import { VehicleDetailModal } from './components/VehicleDetailModal';
import { WorkflowStatusModal } from './components/WorkflowStatusModal';
import { DEFAULT_LANDING_CONTENT } from './data/landingDefaults';
import { hasModulePermission, isStaffRole } from './data/permissions';
import { calculateCif } from './data/ports';
import { DEFAULT_COMPANY_SETTINGS } from './data/seedData';
import {
  getWorldCountryByCode,
  getWorldCountryByPortId,
} from './data/worldCountriesPorts';
import { auth, googleProvider } from './lib/firebase';
import {
  syncUserRoleChangeToHr,
  toggleSavedVehicleForCustomer,
  updateExtendedCustomerProfile,
} from './services/enterpriseService';
import {
  applyExchangeMargins,
  fetchLiveExchangeRates,
  isFirestoreFxCacheStale,
} from './services/exchangeRateService';
import {
  adminUpdateUser,
  claimPendingStaffInvitation,
  clearSampleTradeData,
  convertQuotationToOrder,
  createExportDocument,
  createFinanceRecord,
  createHrLeaveRequest,
  createQuotation,
  createSourcingRequest,
  createStaffInvitation,
  createTeamTask,
  DEFAULT_API_INTEGRATION_CONFIG,
  deleteExportDocument,
  deleteFinanceRecord,
  deleteHrEmployee,
  deleteSalesTarget,
  deleteTeamTask,
  deleteTestimonial,
  deleteVehicle,
  deleteVessel,
  getUserProfile,
  getUserProfileStrict,
  placeAuctionBidWithGuard,
  postOrderMessage,
  postTeamChannelMessage,
  recordAuditLog,
  registerCustomerProfile,
  respondToQuotation,
  reviewHrLeaveRequest,
  revokeStaffInvitation,
  saveApiIntegrationConfig,
  saveBankingDetailsProtected,
  saveCompanySettings,
  saveExchangeRateCache,
  saveHrEmployee,
  saveLandingContent,
  saveSalesTarget,
  saveTestimonial,
  saveVessel,
  seedFullTradeDatabase,
  submitBuyerInquiry,
  subscribeApiIntegrationConfig,
  subscribeAuditLogs,
  subscribeCompanySettings,
  subscribeDocuments,
  subscribeExchangeRateCache,
  subscribeFinanceRecords,
  subscribeHrEmployees,
  subscribeHrLeaveRequests,
  subscribeInquiries,
  subscribeLandingContent,
  subscribeOrderMessages,
  subscribeOrders,
  subscribeOwnUserProfile,
  subscribeQuotations,
  subscribeSalesTargets,
  subscribeSourcingRequests,
  subscribeStaffInvitations,
  subscribeTeamMessages,
  subscribeTeamTasks,
  subscribeTestimonials,
  subscribeUsers,
  subscribeVehicles,
  subscribeVessels,
  syncStaffEmailIndex,
  toggleDocumentVisibility,
  updateFinanceRecordStatus,
  updateInquiryStaff,
  updateOrderLogistics,
  updateSourcingRequestStaff,
  updateTeamTaskDetails,
  updateTeamTaskStatus,
  updateVehicleStatus,
  updateVesselAisTelemetry,
  updateVesselManualUpdate,
} from './services/firestoreService';
import {
  bootstrapAisFleet,
  fetchAisPositions,
  fetchAisStatus,
  mergeVesselsWithLiveAis,
  syncAisFilters,
} from './services/vesselTrackingService';
import type {
  AisServiceStatusResponse,
  ApiIntegrationConfig,
  AppView,
  AuditLogEntry,
  CatalogSourceMode,
  CifBreakdown,
  CompanySettings,
  CurrencyCode,
  CustomerTestimonial,
  ExchangeRateCacheDoc,
  ExportDocument,
  ExportOrder,
  FinanceRecord,
  HrEmployee,
  HrLeaveRequest,
  Inquiry,
  LandingPageContent,
  LiveExchangeRateState,
  LiveVesselTelemetry,
  OrderMessage,
  ProformaDraft,
  Quotation,
  RegisteredVessel,
  SalesTarget,
  ShippingMethod,
  SourcingOption,
  SourcingRequest,
  StaffInvitation,
  TeamChannelMessage,
  TeamTask,
  UserProfile,
  UserRole,
  Vehicle,
} from './types/portal';
import { CustomerPortalView, type CustomerPortalTab } from './views/CustomerPortalView';
import { HowToBuyView } from './views/HowToBuyView';
import { LandingView } from './views/LandingView';
import { OrderTrackerView } from './views/OrderTrackerView';
import { StaffConsoleView } from './views/StaffConsoleView';

const BOOTSTRAP_ADMIN_EMAIL = 'techhub.wali@gmail.com';
const STORAGE_CURRENCY_KEY = 'auzio_currency_v2';
const STORAGE_COUNTRY_KEY = 'auzio_country_v2';
const STORAGE_PORT_KEY = 'auzio_port_v2';

function readStorage(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function createInvoiceNumber(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const r = Math.floor(1000 + Math.random() * 9000);
  return `PI-AUZ-${y}${m}-${r}`;
}

function addDaysIso(days: number): string {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

function isBuyerRole(role: UserRole): boolean {
  return role === 'customer' || role === 'dealer';
}

function formatFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  switch (code) {
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Please switch to Login.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/weak-password':
      return 'Password is too weak. Please choose at least 6 characters.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please check your credentials and try again.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a moment or reset your password.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled in Firebase Authentication settings.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in window was closed before completing.';
    default:
      return err instanceof Error ? err.message : 'Authentication could not be completed.';
  }
}

function isExcludedTestVessel(v: { name?: string; imo?: string; mmsi?: string }): boolean {
  const name = (v.name || '').trim().toLowerCase();
  const imo = (v.imo || '').replace(/\D/g, '');
  const mmsi = (v.mmsi || '').replace(/\D/g, '');
  return name === 'motor gb' || imo === '1256789' || mmsi === '123456789';
}

export default function App() {
  // Navigation & Global Trade Preferences (persisted in localStorage, UK/GBP defaults)
  const [activeView, setActiveView] = useState<AppView>('home');
  const [catalogSourceMode, setCatalogSourceMode] = useState<CatalogSourceMode>('curated');
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  const [customerTab, setCustomerTab] = useState<CustomerPortalTab>('overview');
  const [currency, setCurrencyState] = useState<CurrencyCode>(() =>
    readStorage(STORAGE_CURRENCY_KEY, 'GBP')
  );
  const [selectedCountryCode, setSelectedCountryCode] = useState<string>(() =>
    readStorage(STORAGE_COUNTRY_KEY, 'GB')
  );
  const [selectedPortId, setSelectedPortIdState] = useState<string>(() =>
    readStorage(STORAGE_PORT_KEY, 'southampton-uk')
  );

  // Live Exchange Rates State (zero fake fallback rates)
  const [liveFx, setLiveFx] = useState<LiveExchangeRateState>({
    ok: false,
    loading: true,
    base: 'USD',
    rates: { USD: 1 },
    updatedAt: null,
    provider: 'ExchangeRate-API',
  });

  // Auth & Universal Login State
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [cloudProfile, setCloudProfile] = useState<UserProfile | null>(null);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [loginModalMode, setLoginModalMode] = useState<'login' | 'signup'>('login');
  const [needsProfileCompletion, setNeedsProfileCompletion] = useState(false);
  const [authError, setAuthError] = useState('');
  const [isSigningIn, setIsSigningIn] = useState(false);

  const openAuthModal = useCallback((mode: 'login' | 'signup' = 'login') => {
    setAuthError('');
    setLoginModalMode(mode);
    setLoginModalOpen(true);
  }, []);

  // Cloud Datasets
  const [cloudVehicles, setCloudVehicles] = useState<Vehicle[]>([]);
  const [fxCache, setFxCache] = useState<ExchangeRateCacheDoc | null>(null);
  const [fxCacheLoaded, setFxCacheLoaded] = useState(false);
  const [cloudVessels, setCloudVessels] = useState<RegisteredVessel[]>([]);
  const [integrationConfig, setIntegrationConfig] = useState<ApiIntegrationConfig>(
    DEFAULT_API_INTEGRATION_CONFIG
  );
  const [aisStatus, setAisStatus] = useState<AisServiceStatusResponse | null>(null);
  const [liveAisPositions, setLiveAisPositions] = useState<Record<string, LiveVesselTelemetry>>({});
  const [settings, setSettings] = useState<CompanySettings>(DEFAULT_COMPANY_SETTINGS);
  const [landingContent, setLandingContent] = useState<LandingPageContent>(DEFAULT_LANDING_CONTENT);
  const [testimonials, setTestimonials] = useState<CustomerTestimonial[]>([]);
  const [cloudUsers, setCloudUsers] = useState<UserProfile[]>([]);
  const [cloudRequests, setCloudRequests] = useState<SourcingRequest[]>([]);
  const [cloudQuotations, setCloudQuotations] = useState<Quotation[]>([]);
  const [cloudOrders, setCloudOrders] = useState<ExportOrder[]>([]);
  const [cloudMessages, setCloudMessages] = useState<OrderMessage[]>([]);
  const [cloudDocs, setCloudDocs] = useState<ExportDocument[]>([]);
  const [cloudAuditLogs, setCloudAuditLogs] = useState<AuditLogEntry[]>([]);
  const [cloudInquiries, setCloudInquiries] = useState<Inquiry[]>([]);
  const [cloudFinanceRecords, setCloudFinanceRecords] = useState<FinanceRecord[]>([]);
  const [cloudHrEmployees, setCloudHrEmployees] = useState<HrEmployee[]>([]);
  const [cloudHrLeaveRequests, setCloudHrLeaveRequests] = useState<HrLeaveRequest[]>([]);
  const [cloudTeamTasks, setCloudTeamTasks] = useState<TeamTask[]>([]);
  const [cloudTeamMessages, setCloudTeamMessages] = useState<TeamChannelMessage[]>([]);
  const [cloudSalesTargets, setCloudSalesTargets] = useState<SalesTarget[]>([]);
  const [cloudStaffInvitations, setCloudStaffInvitations] = useState<StaffInvitation[]>([]);

  // Modals & Overlays
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [selectedVehicle, setSelectedVehicle] = useState<Vehicle | null>(null);
  const [prefillSourcingVehicle, setPrefillSourcingVehicle] = useState<Vehicle | null>(null);
  const [workflowModalOpen, setWorkflowModalOpen] = useState(false);
  const [activePolicy, setActivePolicy] = useState<LegalPolicyType | null>(null);
  const [proformaDraft, setProformaDraft] = useState<ProformaDraft | null>(null);
  const [quickQuoteConfig, setQuickQuoteConfig] = useState<{
    vehicleId?: string;
    portId?: string;
    shippingMethod?: ShippingMethod;
    includeInsurance?: boolean;
  } | null>(null);
  const [trackerInitialCode, setTrackerInitialCode] = useState<string>('');
  const [liveLotMap, setLiveLotMap] = useState<Record<string, Vehicle>>({});
  const [importingLiveLot, setImportingLiveLot] = useState<Vehicle | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 4000);
  }, []);

  // Persist Currency, Country, Port & Wishlist preferences
  const handleCurrencyChange = useCallback((code: CurrencyCode) => {
    setCurrencyState(code);
    try {
      localStorage.setItem(STORAGE_CURRENCY_KEY, code);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handlePortChange = useCallback(
    (portId: string, silent = false) => {
      setSelectedPortIdState(portId);
      const matchedCountry = getWorldCountryByPortId(portId);
      setSelectedCountryCode(matchedCountry.code);
      if (matchedCountry.code === 'GB') {
        handleCurrencyChange('GBP');
      }
      try {
        localStorage.setItem(STORAGE_PORT_KEY, portId);
        localStorage.setItem(STORAGE_COUNTRY_KEY, matchedCountry.code);
      } catch {
        // Ignore storage errors
      }
      if (!silent) {
        notify(`Destination updated to ${matchedCountry.name}`);
      }
    },
    [handleCurrencyChange, notify]
  );

  const handleCountryChange = useCallback(
    (countryCode: string) => {
      const country = getWorldCountryByCode(countryCode);
      setSelectedCountryCode(country.code);
      const defaultPort = country.ports[0]?.id || 'southampton-uk';
      setSelectedPortIdState(defaultPort);
      if (country.code === 'GB') {
        handleCurrencyChange('GBP');
      }
      try {
        localStorage.setItem(STORAGE_COUNTRY_KEY, country.code);
        localStorage.setItem(STORAGE_PORT_KEY, defaultPort);
      } catch {
        // Ignore storage errors
      }
      notify(
        country.supportedShipping
          ? `Shipping destination set to ${country.name} (${country.ports[0]?.name})`
          : `Destination set to ${country.name} — Custom shipping quote available`
      );
    },
    [handleCurrencyChange, notify]
  );

  // Fetch live exchange rates only when Firestore 24h cache is absent/stale or on manual refresh
  const loadExchangeRates = useCallback(async (force = false) => {
    setLiveFx((prev) => ({ ...prev, loading: true }));
    const res = await fetchLiveExchangeRates(force);
    setLiveFx(res);
    return res;
  }, []);

  // Firestore-first 24h FX cache guard: avoid unnecessary API requests when Firebase cache is fresh
  useEffect(() => {
    if (!fxCacheLoaded) return;
    const cacheHasRates = Boolean(fxCache && Object.keys(fxCache.rates || {}).length > 1);
    const cacheFresh = cacheHasRates && !isFirestoreFxCacheStale(fxCache);

    if (cacheFresh) {
      setLiveFx((prev) => (prev.loading ? { ...prev, loading: false } : prev));
    } else if (!liveFx.ok) {
      void loadExchangeRates(false);
    }

    // Periodic 30-minute check to trigger automatic 24-hour refresh if session stays open
    const timer = setInterval(() => {
      if (isFirestoreFxCacheStale(fxCache)) {
        void loadExchangeRates(false);
      }
    }, 30 * 60 * 1000);
    return () => clearInterval(timer);
  }, [fxCacheLoaded, fxCache, liveFx.ok, loadExchangeRates]);

  // Sync dynamic SEO metadata from Landing CMS
  useEffect(() => {
    if (landingContent.seoTitle) {
      document.title = landingContent.seoTitle;
    }
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc && landingContent.seoDescription) {
      metaDesc.setAttribute('content', landingContent.seoDescription);
    }
  }, [landingContent.seoTitle, landingContent.seoDescription]);

  // Resolve effective live FX state (Live API -> Firestore 24h cache -> Apply Admin margins)
  const effectiveLiveFx = useMemo<LiveExchangeRateState>(() => {
    const globalMarginPct = fxCache?.globalMarginPct ?? 0;
    const currencyMargins = fxCache?.currencyMargins ?? {};

    if (liveFx.ok && Object.keys(liveFx.rates || {}).length > 1) {
      const rawBase = liveFx.rawRates || liveFx.rates;
      return {
        ...liveFx,
        rates: applyExchangeMargins(rawBase, globalMarginPct, currencyMargins),
        rawRates: rawBase,
        globalMarginPct,
        currencyMargins,
      };
    }

    if (fxCache && Object.keys(fxCache.rates || {}).length > 1) {
      const stale = isFirestoreFxCacheStale(fxCache);
      return {
        ok: true,
        loading: liveFx.loading,
        base: 'USD',
        rates: applyExchangeMargins(fxCache.rates, globalMarginPct, currencyMargins),
        rawRates: fxCache.rates,
        jpyRates: fxCache.jpyRates,
        supportedCount: fxCache.supportedCount || Object.keys(fxCache.rates).length,
        updatedAt: fxCache.updatedAt || null,
        nextUpdateAt: fxCache.nextUpdateAt || null,
        jpyUpdatedAt: fxCache.jpyUpdatedAt || null,
        provider: fxCache.provider || 'ExchangeRate-API (open.er-api.com)',
        attributionUrl: fxCache.attributionUrl || 'https://www.exchangerate-api.com',
        source: 'firestore_cache',
        stale,
        globalMarginPct,
        currencyMargins,
        error: stale
          ? liveFx.error ||
            'Live ExchangeRate-API temporarily unreachable — serving previously saved Firestore rates.'
          : undefined,
      };
    }

    return liveFx;
  }, [liveFx, fxCache]);

  // Merge effective (margin-adjusted) FX rates into settings passed to child views
  const effectiveSettings = useMemo<CompanySettings>(() => {
    if (!effectiveLiveFx.ok) return settings;
    return {
      ...settings,
      exchangeRates: {
        ...settings.exchangeRates,
        ...effectiveLiveFx.rates,
      },
    };
  }, [settings, effectiveLiveFx]);

  const authActionInFlightRef = useRef(false);

  // Resolve real Firebase Auth session, enforce immediate suspension & claim pending staff invitations
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setCloudProfile(null);
        setNeedsProfileCompletion(false);
        return;
      }
      // Avoid racing with an active handleEmailSignIn / handleEmailSignUp / handleUniversalGoogleSignIn call
      if (authActionInFlightRef.current) {
        return;
      }
      const existing = await getUserProfile(user.uid);
      if (existing) {
        if (existing.accountStatus === 'suspended') {
          await signOut(auth);
          setCloudProfile(null);
          setNeedsProfileCompletion(false);
          setActiveView('home');
          setAuthError(
            'This account has been suspended by Administration. Please contact HR or your system administrator.'
          );
          setLoginModalOpen(true);
          return;
        }
        setCloudProfile(existing);
        setNeedsProfileCompletion(false);
        if (existing.defaultPortId) handlePortChange(existing.defaultPortId, true);
      } else if (user.email === BOOTSTRAP_ADMIN_EMAIL && user.emailVerified) {
        setCloudProfile({
          uid: user.uid,
          email: user.email,
          displayName: user.displayName || 'Auzio Owner',
          role: 'admin',
          department: 'Owner & Management',
          designationLevel: 'director',
          accountStatus: 'active',
          twoFactorRequired: true,
          companyName: 'Auzio Traders',
          country: 'United Kingdom',
          defaultPortId: 'southampton-uk',
          phone: '',
          consigneeAddress: '',
          assignedRepName: '',
          assignedRepEmail: '',
          verified: true,
        });
        setNeedsProfileCompletion(false);
      } else if (user.email && user.emailVerified) {
        const claimed = await claimPendingStaffInvitation({
          uid: user.uid,
          email: user.email,
          displayName: user.displayName || '',
        });
        if (claimed) {
          setCloudProfile(claimed);
          setNeedsProfileCompletion(false);
        } else {
          setCloudProfile((prev) => (prev && prev.uid === user.uid ? prev : null));
        }
      } else {
        setCloudProfile((prev) => (prev && prev.uid === user.uid ? prev : null));
      }
    });
    return () => unsub();
  }, [handlePortChange]);

  // Real-time sync of the signed-in user's own profile so Admin role changes & suspensions apply immediately
  useEffect(() => {
    if (!firebaseUser) return;
    const isBootstrapAdmin =
      firebaseUser.email === BOOTSTRAP_ADMIN_EMAIL && firebaseUser.emailVerified;
    const unsub = subscribeOwnUserProfile(firebaseUser.uid, (liveProfile) => {
      if (!liveProfile || authActionInFlightRef.current) return;
      if (liveProfile.accountStatus === 'suspended' && !isBootstrapAdmin) {
        void signOut(auth);
        setCloudProfile(null);
        setNeedsProfileCompletion(false);
        setActiveView('home');
        setAuthError(
          'This account has been suspended by Administration. Please contact HR or your system administrator.'
        );
        setLoginModalOpen(true);
        return;
      }
      setCloudProfile(liveProfile);
      setNeedsProfileCompletion(false);
    });
    return () => unsub();
  }, [firebaseUser]);

  const isSuspendedSession = cloudProfile?.accountStatus === 'suspended';
  const effectiveRole: UserRole =
    cloudProfile && !isSuspendedSession ? cloudProfile.role : 'visitor';
  const isAuthenticated = Boolean(firebaseUser && cloudProfile && !isSuspendedSession);
  const isLiveFirestoreMode = isAuthenticated;
  const activeProfile: UserProfile | null = isSuspendedSession ? null : cloudProfile;

  // Public Firestore subscriptions
  useEffect(() => {
    const unsubV = subscribeVehicles((list) => setCloudVehicles(list));
    const unsubS = subscribeCompanySettings((s) => setSettings(s));
    const unsubL = subscribeLandingContent((c) => setLandingContent(c));
    const unsubFx = subscribeExchangeRateCache((cache) => {
      setFxCache(cache);
      setFxCacheLoaded(true);
    });
    const unsubVessels = subscribeVessels((list) => setCloudVessels(list));
    return () => {
      unsubV();
      unsubS();
      unsubL();
      unsubFx();
      unsubVessels();
    };
  }, []);

  // Role-scoped authenticated Firestore subscriptions
  const realStaff = Boolean(isAuthenticated && isStaffRole(effectiveRole));
  const canViewAudit = Boolean(
    realStaff &&
      (effectiveRole === 'admin' ||
        effectiveRole === 'management' ||
        effectiveRole === 'it' ||
        hasModulePermission(effectiveRole, activeProfile, 'settings', 'view'))
  );
  const canViewFinance = Boolean(
    realStaff && hasModulePermission(effectiveRole, activeProfile, 'accounts', 'view')
  );
  const canViewHr = Boolean(
    realStaff && hasModulePermission(effectiveRole, activeProfile, 'hr', 'view')
  );
  const canViewUsers = Boolean(
    realStaff && hasModulePermission(effectiveRole, activeProfile, 'users', 'view')
  );
  const realCustomerUid =
    isAuthenticated && isBuyerRole(effectiveRole) && firebaseUser ? firebaseUser.uid : null;

  // Enforce RBAC route guards: never allow unauthorized access to Staff Console or Buyer Portal
  useEffect(() => {
    if (activeView === 'staff_console' && !realStaff) {
      setActiveView('home');
    } else if (activeView === 'customer_portal' && !isAuthenticated) {
      setActiveView('home');
    }
  }, [activeView, realStaff, isAuthenticated]);

  // Subscribe to testimonials (public gets approved only; staff gets all for moderation)
  useEffect(() => {
    const unsubT = subscribeTestimonials(realStaff, setTestimonials);
    return () => unsubT();
  }, [realStaff]);

  useEffect(() => {
    const unsubs: (() => void)[] = [];
    const inStaffConsole = realStaff && activeView === 'staff_console';
    const inCustomerPortal = Boolean(realCustomerUid && activeView === 'customer_portal');
    const inOrderTracker = activeView === 'track' || activeView === 'vessel_tracking';
    const salesScope =
      realStaff && (effectiveRole === 'sales' || effectiveRole === 'team_lead') && firebaseUser?.uid
        ? { uid: firebaseUser.uid, email: firebaseUser.email || activeProfile?.email || '' }
        : null;

    if ((realStaff || realCustomerUid) && (inStaffConsole || inCustomerPortal || inOrderTracker)) {
      unsubs.push(subscribeOrders(realStaff, realCustomerUid, setCloudOrders, salesScope));
      unsubs.push(subscribeDocuments(realStaff, realCustomerUid, setCloudDocs));
    } else {
      setCloudOrders([]);
      setCloudDocs([]);
    }

    if (inStaffConsole || inCustomerPortal) {
      unsubs.push(subscribeSourcingRequests(realStaff, realCustomerUid, setCloudRequests, salesScope));
      unsubs.push(subscribeQuotations(realStaff, realCustomerUid, setCloudQuotations, salesScope));
      unsubs.push(subscribeOrderMessages(realStaff, realCustomerUid, setCloudMessages));
    } else {
      setCloudRequests([]);
      setCloudQuotations([]);
      setCloudMessages([]);
    }

    if (inStaffConsole) {
      unsubs.push(subscribeUsers(true, setCloudUsers, salesScope));
      unsubs.push(subscribeInquiries(true, setCloudInquiries, salesScope));
      unsubs.push(subscribeTeamTasks(true, setCloudTeamTasks));
      unsubs.push(subscribeTeamMessages(true, setCloudTeamMessages));
      unsubs.push(subscribeSalesTargets(true, setCloudSalesTargets, salesScope));
      if (effectiveRole !== 'sales') {
        unsubs.push(subscribeApiIntegrationConfig(true, setIntegrationConfig));
      } else {
        setIntegrationConfig(DEFAULT_API_INTEGRATION_CONFIG);
      }
    } else {
      setCloudUsers([]);
      setCloudInquiries([]);
      setCloudTeamTasks([]);
      setCloudTeamMessages([]);
      setCloudSalesTargets([]);
      setIntegrationConfig(DEFAULT_API_INTEGRATION_CONFIG);
    }

    if (inStaffConsole && canViewUsers) {
      unsubs.push(subscribeStaffInvitations(true, setCloudStaffInvitations));
    } else {
      setCloudStaffInvitations([]);
    }

    if (inStaffConsole && canViewFinance) {
      unsubs.push(subscribeFinanceRecords(true, setCloudFinanceRecords));
    } else {
      setCloudFinanceRecords([]);
    }

    if (inStaffConsole && canViewHr) {
      const canViewAllHrEmployees =
        effectiveRole === 'owner' ||
        effectiveRole === 'admin' ||
        effectiveRole === 'sub_admin' ||
        effectiveRole === 'manager' ||
        effectiveRole === 'management' ||
        effectiveRole === 'sales_manager' ||
        effectiveRole === 'hr';
      const canViewAllLeave = canViewAllHrEmployees || effectiveRole === 'team_lead';
      const selfEmail = canViewAllHrEmployees
        ? null
        : firebaseUser?.email || activeProfile?.email || null;
      const selfUid = canViewAllLeave ? null : firebaseUser?.uid || null;
      unsubs.push(subscribeHrEmployees(true, setCloudHrEmployees, selfEmail));
      unsubs.push(subscribeHrLeaveRequests(true, setCloudHrLeaveRequests, selfUid));
    } else {
      setCloudHrEmployees([]);
      setCloudHrLeaveRequests([]);
    }

    if (inStaffConsole && canViewAudit) {
      unsubs.push(subscribeAuditLogs(true, setCloudAuditLogs));
    } else {
      setCloudAuditLogs([]);
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [
    activeView,
    realStaff,
    effectiveRole,
    firebaseUser?.uid,
    firebaseUser?.email,
    activeProfile?.email,
    canViewUsers,
    canViewFinance,
    canViewHr,
    canViewAudit,
    realCustomerUid,
  ]);

  // One-time guarded sync of staffByEmail index for Admin/HR so existing staff accounts resolve safely by UID or email in Firestore Rules
  const syncedStaffEmailSigsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const canSyncIndex =
      realStaff &&
      (effectiveRole === 'owner' ||
        effectiveRole === 'admin' ||
        effectiveRole === 'sub_admin' ||
        effectiveRole === 'hr');
    if (!canSyncIndex || cloudUsers.length === 0) return;

    const toSync = cloudUsers.filter((u) => {
      if (!isStaffRole(u.role) || !u.email || !u.email.includes('@')) return false;
      const sig = `${u.email.trim().toLowerCase()}|${u.role}|${u.accountStatus || 'active'}|${Boolean(u.archived)}`;
      if (syncedStaffEmailSigsRef.current.has(sig)) return false;
      try {
        if (localStorage.getItem(`auzio_staff_idx_${u.email.trim().toLowerCase()}`) === sig) {
          syncedStaffEmailSigsRef.current.add(sig);
          return false;
        }
      } catch {
        // ignore storage errors
      }
      return true;
    });

    if (toSync.length === 0) return;
    toSync.forEach((u) => {
      const cleanEmail = u.email.trim().toLowerCase();
      const sig = `${cleanEmail}|${u.role}|${u.accountStatus || 'active'}|${Boolean(u.archived)}`;
      syncedStaffEmailSigsRef.current.add(sig);
      void syncStaffEmailIndex({
        uid: u.uid,
        email: cleanEmail,
        displayName: u.displayName,
        role: u.role,
        department: u.department,
        employeeCode: u.employeeCode,
        reportingManagerName: u.reportingManagerName,
        accountStatus: u.accountStatus || 'active',
        archived: Boolean(u.archived),
        permissions: u.permissions,
      }).then(() => {
        try {
          localStorage.setItem(`auzio_staff_idx_${cleanEmail}`, sig);
        } catch {
          // ignore storage errors
        }
      });
    });
  }, [realStaff, effectiveRole, cloudUsers]);

  // Staff capability checks for ExchangeRate cache writes & Vessel AIS persistence
  const canPersistFxCache = Boolean(
    realStaff &&
      (effectiveRole === 'admin' ||
        effectiveRole === 'management' ||
        effectiveRole === 'accounts' ||
        effectiveRole === 'it' ||
        hasModulePermission(effectiveRole, activeProfile, 'settings', 'edit'))
  );
  const canPersistVessels = Boolean(
    realStaff &&
      (effectiveRole === 'admin' ||
        effectiveRole === 'management' ||
        effectiveRole === 'operations' ||
        effectiveRole === 'it' ||
        hasModulePermission(effectiveRole, activeProfile, 'logistics', 'edit'))
  );

  // Persist fresh ExchangeRate-API raw snapshot to Firestore every 24h when authorized staff is active
  const persistExchangeRateSnapshot = useCallback(
    async (fx: LiveExchangeRateState) => {
      const rawRates = fx.rawRates || fx.rates;
      if (!canPersistFxCache || !fx.ok || Object.keys(rawRates || {}).length < 2) return;
      await saveExchangeRateCache({
        base: 'USD',
        rates: rawRates,
        jpyRates: fx.jpyRates || { JPY: 1 },
        supportedCount: fx.supportedCount || Object.keys(rawRates).length,
        globalMarginPct: fxCache?.globalMarginPct ?? 0,
        currencyMargins: fxCache?.currencyMargins ?? {},
        provider: fx.provider || 'ExchangeRate-API (open.er-api.com)',
        attributionUrl: fx.attributionUrl || 'https://www.exchangerate-api.com',
        updatedAt: fx.updatedAt || new Date().toISOString(),
        nextUpdateAt: fx.nextUpdateAt || '',
        jpyUpdatedAt: fx.jpyUpdatedAt || '',
        lastSyncStatus: 'ok',
        lastError: '',
      });
    },
    [canPersistFxCache, fxCache?.globalMarginPct, fxCache?.currencyMargins]
  );

  useEffect(() => {
    if (
      canPersistFxCache &&
      integrationConfig.exchangeRateEnabled &&
      liveFx.ok &&
      isFirestoreFxCacheStale(fxCache)
    ) {
      void persistExchangeRateSnapshot(liveFx);
    }
  }, [
    canPersistFxCache,
    integrationConfig.exchangeRateEnabled,
    liveFx,
    fxCache,
    persistExchangeRateSnapshot,
  ]);

  const handleManualFxRefresh = useCallback(async () => {
    const fresh = await loadExchangeRates(true);
    if (fresh.ok && canPersistFxCache) {
      await persistExchangeRateSnapshot(fresh);
      if (realStaff) {
        await saveApiIntegrationConfig({
          ...integrationConfig,
          lastFxSyncAt: new Date().toISOString(),
        });
      }
      notify(`Exchange rates synced (${Object.keys(fresh.rates).length} currencies cached to Firestore)`);
    } else if (!fresh.ok) {
      notify('Live FX API unreachable — serving saved Firestore exchange rates');
    }
  }, [
    loadExchangeRates,
    canPersistFxCache,
    persistExchangeRateSnapshot,
    realStaff,
    integrationConfig,
    notify,
  ]);

  // Filter out test vessel "Motor gb" (IMO 1256789 / MMSI 123456789) from logistics & tracking
  const sanitizedCloudVessels = useMemo(
    () => cloudVessels.filter((v) => !isExcludedTestVessel(v)),
    [cloudVessels]
  );

  const sanitizedLiveAisPositions = useMemo(() => {
    const next: Record<string, LiveVesselTelemetry> = {};
    for (const [mmsi, pos] of Object.entries(liveAisPositions)) {
      if (
        !isExcludedTestVessel({
          name: pos.vesselName,
          imo: pos.imo,
          mmsi: pos.mmsi || mmsi,
        })
      ) {
        next[mmsi] = pos;
      }
    }
    return next;
  }, [liveAisPositions]);

  // AISStream Vessel Tracking: merge Firestore vessels with live server-side AIS telemetry
  const mergedVessels = useMemo(
    () => mergeVesselsWithLiveAis(sanitizedCloudVessels, sanitizedLiveAisPositions),
    [sanitizedCloudVessels, sanitizedLiveAisPositions]
  );

  const refreshAisTracking = useCallback(async () => {
    try {
      const [statusRes, posRes] = await Promise.all([fetchAisStatus(), fetchAisPositions()]);
      if (statusRes) setAisStatus(statusRes);
      if (posRes) setLiveAisPositions(posRes);
    } catch {
      // Non-blocking fallback to persisted Firestore vessel data
    }
  }, []);

  // Poll live AIS positions when viewing vessel tracking, order tracker, customer orders, or staff console
  useEffect(() => {
    const needsAisPoll =
      activeView === 'vessel_tracking' ||
      activeView === 'track' ||
      activeView === 'customer_portal' ||
      activeView === 'staff_console' ||
      sanitizedCloudVessels.length > 0;
    if (!needsAisPoll) return;
    void refreshAisTracking();
    const timer = setInterval(() => {
      void refreshAisTracking();
    }, 30000);
    return () => clearInterval(timer);
  }, [activeView, sanitizedCloudVessels.length, refreshAisTracking]);

  // Bootstrap public registered fleet MMSIs if backend restarted before any staff user logged in
  useEffect(() => {
    if (realStaff || sanitizedCloudVessels.length === 0) return;
    const activeMmsis = sanitizedCloudVessels
      .filter((v) => v.trackingEnabled && /^\d{9}$/.test(v.mmsi))
      .map((v) => v.mmsi);
    if (activeMmsis.length === 0) return;
    void bootstrapAisFleet(activeMmsis).then((status) => {
      if (status) setAisStatus(status);
    });
  }, [realStaff, sanitizedCloudVessels]);

  // Sync registered active 9-digit MMSIs to backend AISStream manager whenever staff & vessels are ready
  useEffect(() => {
    if (!realStaff || !firebaseUser) return;
    const activeMmsis = sanitizedCloudVessels
      .filter((v) => v.trackingEnabled && /^\d{9}$/.test(v.mmsi))
      .map((v) => v.mmsi);
    let cancelled = false;
    void (async () => {
      try {
        const token = await firebaseUser.getIdToken();
        if (cancelled) return;
        const updatedStatus = await syncAisFilters(token, {
          enabled: integrationConfig.vesselTrackingEnabled,
          mmsis: activeMmsis,
        });
        if (!cancelled && updatedStatus) {
          setAisStatus(updatedStatus);
        }
      } catch {
        // Ignore transient filter sync errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [realStaff, firebaseUser, cloudVessels, integrationConfig.vesselTrackingEnabled]);

  // Persist newer live AIS telemetry into Firestore vessels/{vesselId}
  const handlePersistLiveAisToFirestore = useCallback(async (): Promise<number> => {
    if (!canPersistVessels) return 0;
    let updatedCount = 0;
    for (const v of cloudVessels) {
      const live = liveAisPositions[v.mmsi];
      if (!live || !live.lastAisUpdateAt) continue;
      const liveTs = Date.parse(live.lastAisUpdateAt);
      const savedTs = v.lastAisUpdateAt ? Date.parse(v.lastAisUpdateAt) : 0;
      if (!Number.isNaN(liveTs) && liveTs > savedTs) {
        await updateVesselAisTelemetry(v, live);
        updatedCount += 1;
      }
    }
    return updatedCount;
  }, [canPersistVessels, cloudVessels, liveAisPositions]);

  // Auto-save fresher live AIS positions to Firestore when an authorized staff member is online
  useEffect(() => {
    if (!canPersistVessels || Object.keys(liveAisPositions).length === 0) return;
    void handlePersistLiveAisToFirestore();
  }, [canPersistVessels, liveAisPositions, handlePersistLiveAisToFirestore]);

  // Live Firestore datasets only (zero fake seed fallbacks)
  const vehicles = cloudVehicles;
  const persistedVehicleIds = useMemo(
    () => new Set(cloudVehicles.map((v) => v.id)),
    [cloudVehicles]
  );

  const users = cloudUsers;
  const sourcingRequests = cloudRequests;
  const quotations = cloudQuotations;
  const orders = cloudOrders;
  const messages = cloudMessages;
  const documents = cloudDocs;
  const auditLogs = cloudAuditLogs;

  // Universal Login Flow — automatically identifies assigned role & routes user
  const handleUniversalGoogleSignIn = async () => {
    setAuthError('');
    setIsSigningIn(true);
    authActionInFlightRef.current = true;
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const user = cred.user;
      await user.getIdToken().catch(() => undefined);
      const lookup = await getUserProfileStrict(user.uid);
      if (lookup.error) {
        setAuthError('Unable to verify your account right now. Please try signing in again.');
        return;
      }
      const profile = lookup.profile;
      const isBootstrapAdmin = user.email === BOOTSTRAP_ADMIN_EMAIL && user.emailVerified;

      if (profile) {
        if (profile.accountStatus === 'suspended') {
          await signOut(auth);
          setCloudProfile(null);
          setNeedsProfileCompletion(false);
          setAuthError(
            'This account has been suspended by Administration. Please contact HR or your system administrator.'
          );
          return;
        }
        setCloudProfile(profile);
        setNeedsProfileCompletion(false);
        setLoginModalOpen(false);
        if (profile.defaultPortId) handlePortChange(profile.defaultPortId, true);

        if (isStaffRole(profile.role)) {
          setActiveView('staff_console');
          void recordAuditLog({
            actorRole: profile.role,
            action: 'staff_login_success',
            targetType: 'user',
            targetId: user.uid,
            summary: `Team member signed in: ${user.email} (${profile.role}).`,
          });
          notify(`Welcome back, ${profile.displayName}`);
        } else {
          setActiveView('customer_portal');
          void recordAuditLog({
            actorRole: profile.role,
            action: 'login_success',
            targetType: 'user',
            targetId: user.uid,
            summary: `Buyer signed in: ${profile.companyName || profile.displayName}.`,
          });
          notify(`Signed in to your Buyer Portal (${profile.companyName || profile.displayName})`);
        }
        return;
      }

      if (isBootstrapAdmin) {
        const adminProfile: UserProfile = {
          uid: user.uid,
          email: user.email || BOOTSTRAP_ADMIN_EMAIL,
          displayName: user.displayName || 'Auzio Owner',
          role: 'admin',
          department: 'Owner & Management',
          designationLevel: 'director',
          accountStatus: 'active',
          twoFactorRequired: true,
          companyName: 'Auzio Traders',
          country: 'United Kingdom',
          defaultPortId: 'southampton-uk',
          phone: '',
          consigneeAddress: '',
          assignedRepName: '',
          assignedRepEmail: '',
          verified: true,
        };
        setCloudProfile(adminProfile);
        setNeedsProfileCompletion(false);
        setLoginModalOpen(false);
        setActiveView('staff_console');
        notify('Signed in to Auzio Traders Management Console');
        return;
      }

      // Check for Admin-provisioned employee invitation matching verified Google email
      if (user.email && user.emailVerified) {
        const claimed = await claimPendingStaffInvitation({
          uid: user.uid,
          email: user.email,
          displayName: user.displayName || '',
        });
        if (claimed) {
          setCloudProfile(claimed);
          setNeedsProfileCompletion(false);
          setLoginModalOpen(false);
          setActiveView('staff_console');
          notify(
            `Welcome to your ${claimed.department || 'Department'} Dashboard, ${claimed.displayName}`
          );
          return;
        }
      }

      // First-time buyer account: prompt profile completion (strictly customer or dealer)
      setNeedsProfileCompletion(true);
    } catch (err) {
      setAuthError(formatFirebaseAuthError(err));
    } finally {
      authActionInFlightRef.current = false;
      setIsSigningIn(false);
    }
  };

  // Open Email & Password Registration — anyone can sign up; triggers email verification
  const handleEmailSignUp = async (input: {
    fullName: string;
    email: string;
    password: string;
  }) => {
    setAuthError('');
    setIsSigningIn(true);
    authActionInFlightRef.current = true;
    try {
      const cred = await createUserWithEmailAndPassword(auth, input.email.trim(), input.password);
      await updateProfile(cred.user, { displayName: input.fullName.trim() });
      await cred.user.getIdToken(true).catch(() => undefined);
      await sendEmailVerification(cred.user).catch(() => {});

      if (!auth.currentUser || auth.currentUser.uid !== cred.user.uid) {
        setAuthError('Your sign-in session ended during registration. Please sign in again.');
        return;
      }

      const country = getWorldCountryByCode(selectedCountryCode);
      const claimed = await claimPendingStaffInvitation({
        uid: cred.user.uid,
        email: cred.user.email || input.email.trim(),
        displayName: input.fullName.trim(),
      });
      const created =
        claimed ||
        (await registerCustomerProfile({
          uid: cred.user.uid,
          email: cred.user.email || input.email.trim(),
          accountType: 'customer',
          displayName: input.fullName.trim(),
          companyName: '',
          country: country.name,
          defaultPortId: selectedPortId,
          phone: '',
          consigneeAddress: '',
        }));

      setCloudProfile(created);
      setNeedsProfileCompletion(false);
      setLoginModalOpen(false);
      setActiveView(isStaffRole(created.role) ? 'staff_console' : 'customer_portal');
      notify(
        isStaffRole(created.role)
          ? `Welcome to Auzio Traders Console, ${created.displayName}!`
          : `Welcome, ${created.displayName}! Please check your email to verify your account.`
      );
    } catch (err) {
      setAuthError(formatFirebaseAuthError(err));
    } finally {
      authActionInFlightRef.current = false;
      setIsSigningIn(false);
    }
  };

  // Email & Password Login — automatically routes user to their Admin-assigned role dashboard
  const handleEmailSignIn = async (input: { email: string; password: string }) => {
    setAuthError('');
    setIsSigningIn(true);
    authActionInFlightRef.current = true;
    try {
      const cred = await signInWithEmailAndPassword(auth, input.email.trim(), input.password);
      const user = cred.user;
      await user.getIdToken().catch(() => undefined);

      if (!auth.currentUser || auth.currentUser.uid !== user.uid) {
        setAuthError('Your sign-in session ended unexpectedly. Please try signing in again.');
        return;
      }

      const lookup = await getUserProfileStrict(user.uid);
      if (lookup.error) {
        setAuthError('Unable to load your account profile right now. Please try signing in again.');
        return;
      }
      let profile = lookup.profile;

      if (!profile) {
        if (!auth.currentUser || auth.currentUser.uid !== user.uid) {
          return;
        }
        const claimed = await claimPendingStaffInvitation({
          uid: user.uid,
          email: user.email || input.email.trim(),
          displayName: user.displayName || input.email.split('@')[0] || 'Auzio User',
        });
        if (claimed) {
          profile = claimed;
        } else {
          const country = getWorldCountryByCode(selectedCountryCode);
          profile = await registerCustomerProfile({
            uid: user.uid,
            email: user.email || input.email.trim(),
            accountType: 'customer',
            displayName: user.displayName || input.email.split('@')[0] || 'Auzio User',
            companyName: '',
            country: country.name,
            defaultPortId: selectedPortId,
            phone: '',
            consigneeAddress: '',
          });
        }
      }

      if (profile.accountStatus === 'suspended') {
        await signOut(auth);
        setCloudProfile(null);
        setNeedsProfileCompletion(false);
        setAuthError(
          'This account has been suspended by Administration. Please contact HR or your system administrator.'
        );
        return;
      }

      setCloudProfile(profile);
      setNeedsProfileCompletion(false);
      setLoginModalOpen(false);
      if (profile.defaultPortId) handlePortChange(profile.defaultPortId, true);

      if (isStaffRole(profile.role)) {
        setActiveView('staff_console');
        void recordAuditLog({
          actorRole: profile.role,
          action: 'staff_login_success',
          targetType: 'user',
          targetId: user.uid,
          summary: `Team member signed in via email: ${profile.email} (${profile.role}).`,
        });
        notify(`Welcome back, ${profile.displayName}`);
      } else {
        setActiveView('customer_portal');
        void recordAuditLog({
          actorRole: profile.role,
          action: 'login_success',
          targetType: 'user',
          targetId: user.uid,
          summary: `Account signed in via email: ${profile.email}.`,
        });
        notify(`Welcome back, ${profile.displayName}`);
      }
    } catch (err) {
      setAuthError(formatFirebaseAuthError(err));
    } finally {
      authActionInFlightRef.current = false;
      setIsSigningIn(false);
    }
  };

  const handleResetPassword = async (email: string): Promise<boolean> => {
    setAuthError('');
    setIsSigningIn(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      return true;
    } catch (err) {
      setAuthError(formatFirebaseAuthError(err));
      return false;
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleCompleteBuyerProfile = async (input: {
    accountType: 'customer' | 'dealer';
    displayName: string;
    companyName: string;
    country: string;
    defaultPortId: string;
    phone: string;
    consigneeAddress: string;
  }) => {
    const activeAuthUser = auth.currentUser;
    if (!firebaseUser || !activeAuthUser || activeAuthUser.uid !== firebaseUser.uid) {
      setNeedsProfileCompletion(false);
      throw new Error('Your sign-in session is no longer active. Please sign in again.');
    }
    const created = await registerCustomerProfile({
      uid: activeAuthUser.uid,
      email: activeAuthUser.email || firebaseUser.email || '',
      ...input,
    });
    setCloudProfile(created);
    setNeedsProfileCompletion(false);
    setLoginModalOpen(false);
    handlePortChange(created.defaultPortId, true);
    setActiveView('customer_portal');
    notify(`Account activated for ${created.companyName || created.displayName}`);
  };

  const handleSignOut = async () => {
    if (firebaseUser) {
      await signOut(auth);
    }
    setCloudProfile(null);
    if (activeView === 'customer_portal' || activeView === 'staff_console') {
      setActiveView('home');
    }
    notify('Signed out safely');
  };

  // Unified Navigation Handler (normalizes 'catalog' into unified Home #vehicle-catalog)
  const handleNavigateView = useCallback(
    (view: AppView, opts?: { sourceMode?: CatalogSourceMode; anchor?: string }) => {
      if (opts?.sourceMode) {
        setCatalogSourceMode(opts.sourceMode);
      }
      const targetView: AppView =
        view === 'catalog' ? 'home' : view === 'vessel_tracking' ? 'track' : view;
      const targetAnchor = opts?.anchor || (view === 'catalog' ? 'vehicle-catalog' : undefined);
      setActiveView(targetView);
      if (targetAnchor) {
        setTimeout(() => {
          const el = document.getElementById(targetAnchor);
          el?.scrollIntoView({ behavior: 'smooth' });
        }, 80);
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    []
  );

  // Compare toggle (max 4)
  const handleToggleCompare = (vehicleId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(vehicleId)) return prev.filter((id) => id !== vehicleId);
      if (prev.length >= 4) {
        notify('Comparison matrix supports up to 4 vehicles at once.');
        return prev;
      }
      return [...prev, vehicleId];
    });
  };

  // Save / bookmark vehicle toggle (persisted to customer Firestore profile)
  const handleToggleSavedVehicle = async (vehicleId: string) => {
    if (!isAuthenticated || !activeProfile) {
      openAuthModal('login');
      notify('Sign in to save vehicles to your shortlist.');
      return;
    }
    const current = activeProfile.savedVehicleIds || [];
    try {
      const next = await toggleSavedVehicleForCustomer(activeProfile.uid, current, vehicleId);
      setCloudProfile((prev) => (prev ? { ...prev, savedVehicleIds: next } : prev));
      notify(
        next.includes(vehicleId) ? 'Saved to your shortlist' : 'Removed from saved vehicles'
      );
    } catch {
      notify('Could not update saved vehicles right now.');
    }
  };

  // Proforma Invoice trigger (preserves confirmed invoice exchange rates when locked)
  const openProformaForVehicle = (params: {
    vehicle: Vehicle;
    cif: CifBreakdown;
    consigneeName?: string;
    consigneeAddress?: string;
    consigneePhone?: string;
    consigneeEmail?: string;
    trackingCode?: string;
    currency?: CurrencyCode;
    lockedExchangeRate?: number;
    lockedRateDate?: string;
    isRateLocked?: boolean;
  }) => {
    const today = new Date().toISOString().slice(0, 10);
    const targetCurrency = params.currency || currency;
    const currentAppliedRate =
      effectiveSettings.exchangeRates[targetCurrency] || (targetCurrency === 'USD' ? 1 : undefined);
    setProformaDraft({
      invoiceNumber: createInvoiceNumber(),
      issueDate: today,
      validUntilDate: addDaysIso(effectiveSettings.invoiceValidityDays || 14),
      vehicle: params.vehicle,
      cif: params.cif,
      currency: targetCurrency,
      lockedExchangeRate: params.lockedExchangeRate || currentAppliedRate,
      lockedRateDate: params.lockedRateDate || effectiveLiveFx.updatedAt || today,
      isRateLocked: params.isRateLocked ?? Boolean(params.lockedExchangeRate),
      consigneeName:
        params.consigneeName || activeProfile?.companyName || activeProfile?.displayName || '',
      consigneeAddress: params.consigneeAddress || activeProfile?.consigneeAddress || '',
      consigneePhone: params.consigneePhone || activeProfile?.phone || '',
      consigneeEmail: params.consigneeEmail || activeProfile?.email || '',
      trackingCode: params.trackingCode,
    });
  };

  // Start Bid Request from Catalogue or Vehicle Detail Modal
  const handleStartBidRequest = (vehicle: Vehicle) => {
    setSelectedVehicle(null);
    setPrefillSourcingVehicle(vehicle);
    if (isAuthenticated && isBuyerRole(effectiveRole)) {
      setCustomerTab('sourcing');
      setActiveView('customer_portal');
    } else {
      setAuthError('');
      setLoginModalOpen(true);
      notify('Please sign in to submit an authorized auction Max Bid Ceiling.');
    }
  };

  const handleOpenSourcingWizard = () => {
    if (isAuthenticated && isBuyerRole(effectiveRole)) {
      setCustomerTab('sourcing');
      setActiveView('customer_portal');
    } else {
      setAuthError('');
      setLoginModalOpen(true);
    }
  };

  const canImportToFirestore =
    isAuthenticated && ['operations', 'management', 'admin'].includes(effectiveRole);

  const handleRegisterLiveVehicles = useCallback((items: Vehicle[]) => {
    setLiveLotMap((prev) => {
      const next = { ...prev };
      for (const item of items) {
        next[item.id] = item;
      }
      return next;
    });
  }, []);

  const compareVehiclesList = useMemo(() => {
    const byId = new Map<string, Vehicle>();
    for (const v of vehicles) byId.set(v.id, v);
    for (const [id, v] of Object.entries(liveLotMap)) {
      if (!byId.has(id)) byId.set(id, v);
    }
    return compareIds
      .map((id) => byId.get(id))
      .filter((v): v is Vehicle => Boolean(v));
  }, [vehicles, liveLotMap, compareIds]);

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
        {gmpQuotaExceeded && (
          <div className="bg-red-50 border-b border-red-200 text-red-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-red-950 hover:text-red-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}
        {activeView !== 'staff_console' && activeView !== 'customer_portal' && (
          <Navbar
            activeView={activeView}
            currency={currency}
            selectedCountryCode={selectedCountryCode}
            selectedPortId={selectedPortId}
            liveFx={effectiveLiveFx}
            settings={effectiveSettings}
            landingContent={landingContent}
            isAuthenticated={isAuthenticated}
            userRole={effectiveRole}
            userProfile={activeProfile}
            onNavigateView={handleNavigateView}
            onCurrencyChange={handleCurrencyChange}
            onCountryChange={handleCountryChange}
            onPortChange={(pid) => handlePortChange(pid)}
            onOpenLogin={openAuthModal}
            onSignOut={() => void handleSignOut()}
          />
        )}

        {/* Floating Compare Tray when buyer selects vehicles to compare */}
        {activeView !== 'staff_console' && activeView !== 'customer_portal' && compareIds.length > 0 && (
          <div className="bg-[#0B1B33] text-white border-b border-white/15 no-print">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2">
                <GitCompare className="w-4 h-4 text-red-400" />
                <span>
                  <strong>{compareIds.length}</strong> vehicle{compareIds.length === 1 ? '' : 's'}{' '}
                  selected for side-by-side comparison
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCompareOpen(true)}
                  className="px-3.5 py-1 rounded-lg bg-[#C8102E] hover:bg-[#A30D25] text-white font-semibold cursor-pointer"
                >
                  Compare Now
                </button>
                <button
                  type="button"
                  onClick={() => setCompareIds([])}
                  className="text-slate-300 hover:text-white cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>
          </div>
        )}

        <main className="flex-1">
          {(activeView === 'home' || activeView === 'catalog') && (
            <LandingView
              vehicles={vehicles}
              orders={orders}
              currency={currency}
              liveFx={effectiveLiveFx}
              settings={effectiveSettings}
              selectedCountryCode={selectedCountryCode}
              selectedPortId={selectedPortId}
              catalogSourceMode={catalogSourceMode}
              landingContent={landingContent}
              testimonials={testimonials}
              compareIds={compareIds}
              savedVehicleIds={activeProfile?.savedVehicleIds || []}
              canImportToFirestore={canImportToFirestore}
              isAuthenticated={isAuthenticated}
              userProfile={activeProfile}
              onOpenLogin={openAuthModal}
              onOpenDashboard={() =>
                setActiveView(isStaffRole(effectiveRole) ? 'staff_console' : 'customer_portal')
              }
              onCountryChange={handleCountryChange}
              onPortChange={(pid) => handlePortChange(pid)}
              onSourceModeChange={setCatalogSourceMode}
              onToggleSavedVehicle={(vid) => void handleToggleSavedVehicle(vid)}
              onDealerInquirySubmitted={(code) =>
                notify(`Dealer stock inquiry saved — Reference ${code}`)
              }
              onNavigateView={handleNavigateView}
              onSelectVehicle={(v) => setSelectedVehicle(v)}
              onOpenProforma={({ vehicle, cif }) => openProformaForVehicle({ vehicle, cif })}
              onStartBidRequest={handleStartBidRequest}
              onRequestShippingQuote={(vehicle) => {
                setQuickQuoteConfig({
                  vehicleId: vehicle.id,
                  portId: selectedPortId,
                  shippingMethod: 'roro',
                  includeInsurance: true,
                });
              }}
              onOpenSourcingWizard={handleOpenSourcingWizard}
              onOpenWorkflowStatus={() => setWorkflowModalOpen(true)}
              onToggleCompare={handleToggleCompare}
              onImportLiveLot={(lot) => setImportingLiveLot(lot)}
              onRegisterLiveVehicles={handleRegisterLiveVehicles}
              onSubmitGeneralInquiry={async (input) => {
                const res = await submitBuyerInquiry({
                  type: 'inquiry',
                  vehicleId: 'GENERAL',
                  isVehiclePersisted: false,
                  vehicleStockCode: 'GEN-QUOTE',
                  vehicleTitle: input.subject.slice(0, 120),
                  buyerName: input.buyerName,
                  buyerEmail: input.buyerEmail,
                  buyerPhone: input.buyerPhone,
                  buyerCountry: input.buyerCountry,
                  destinationPortId: input.destinationPortId,
                  destinationPortName: input.destinationPortName,
                  shippingMethod: 'roro',
                  includeInsurance: true,
                  fobPriceUsd: 0,
                  freightUsd: 0,
                  inspectionUsd: 0,
                  insuranceUsd: 0,
                  quotedCifUsd: 0,
                  currency: 'USD',
                  message: input.message,
                });
                notify(`Inquiry logged — Reference ${res.trackingCode}`);
                return res.trackingCode;
              }}
            />
          )}

          {activeView === 'how_to_buy' && (
            <HowToBuyView
              settings={effectiveSettings}
              landingContent={landingContent}
              onOpenLogin={() => {
                setAuthError('');
                setLoginModalOpen(true);
              }}
              onOpenSourcingWizard={handleOpenSourcingWizard}
              onNavigateView={handleNavigateView}
            />
          )}

          {(activeView === 'track' || activeView === 'vessel_tracking') && (
            <OrderTrackerView
              initialCode={trackerInitialCode}
              defaultTab={activeView === 'vessel_tracking' ? 'vessel' : 'order'}
              isAuthenticated={isAuthenticated}
              settings={effectiveSettings}
              vessels={mergedVessels}
              liveAisPositions={sanitizedLiveAisPositions}
              aisStatus={aisStatus}
              orders={orders}
              documents={documents}
              canRegisterVessels={canPersistVessels}
              onQuickRegisterVessel={async (v) => {
                const { id: _ignore, createdAt: _c, updatedAt: _u, ...payload } = v;
                await saveVessel(payload);
                notify(`Saved ${v.name} (MMSI ${v.mmsi}) to Fleet Roster in Firestore`);
              }}
              onRefreshPositions={refreshAisTracking}
            />
          )}

          {activeView === 'customer_portal' && (
            <CustomerPortalView
              activeTab={customerTab}
              onTabChange={setCustomerTab}
              profile={isBuyerRole(effectiveRole) ? activeProfile : null}
              currency={currency}
              settings={effectiveSettings}
              vehicles={vehicles}
              sourcingRequests={sourcingRequests}
              quotations={quotations}
              orders={orders}
              vessels={mergedVessels}
              messages={messages}
              documents={documents}
              savedVehicleIds={activeProfile?.savedVehicleIds || []}
              prefillVehicle={prefillSourcingVehicle}
              isLiveFirestoreMode={isLiveFirestoreMode}
              onClearPrefillVehicle={() => setPrefillSourcingVehicle(null)}
              onToggleSavedVehicle={(vid) => void handleToggleSavedVehicle(vid)}
              onSelectVehicle={(v) => setSelectedVehicle(v)}
              onNotify={notify}
              onNavigateHome={() => setActiveView('home')}
              onSignOut={() => void handleSignOut()}
              onOpenVesselTracking={() => handleNavigateView('track')}
              onOpenCustomerLogin={() => {
                setAuthError('');
                setLoginModalOpen(true);
              }}
              onOpenProforma={({
                vehicle,
                cif,
                trackingCode,
                currency: lockedCurrency,
                lockedExchangeRate,
                lockedRateDate,
                isRateLocked,
              }) =>
                openProformaForVehicle({
                  vehicle,
                  cif,
                  trackingCode,
                  currency: lockedCurrency,
                  lockedExchangeRate,
                  lockedRateDate,
                  isRateLocked,
                })
              }
              onSaveProfile={async (updates) => {
                if (!activeProfile) return;
                await updateExtendedCustomerProfile(activeProfile.uid, updates);
                setCloudProfile({ ...activeProfile, ...updates });
                handlePortChange(updates.defaultPortId, true);
                notify('Buyer profile & consignee details saved');
              }}
              onCreateSourcingRequest={async (input) => {
                if (!activeProfile) throw new Error('Not signed in');
                const code = await createSourcingRequest({
                  ...input,
                  customerId: activeProfile.uid,
                  customerName: activeProfile.displayName,
                  customerCompany: activeProfile.companyName,
                });
                notify(`Sourcing Request ${code} saved to Sourcing Queue`);
                return code;
              }}
              onRespondQuotation={async ({ quotation, decision, declineReason }) => {
                if (!activeProfile) return;
                await respondToQuotation({
                  quotation,
                  decision,
                  actorUid: activeProfile.uid,
                  declineReason,
                });
                notify(
                  decision === 'approved'
                    ? `Quotation ${quotation.quoteNumber} approved & Max Bid Ceiling authorized`
                    : `Quotation ${quotation.quoteNumber} declined`
                );
              }}
              onSendOrderMessage={async (orderId, body) => {
                if (!activeProfile) return;
                await postOrderMessage({
                  orderId,
                  customerId: activeProfile.uid,
                  senderUid: activeProfile.uid,
                  senderName: activeProfile.displayName,
                  senderRole: activeProfile.role,
                  body,
                  isInternalStaffOnly: false,
                });
                notify('Message sent to Export Desk');
              }}
            />
          )}

          {activeView === 'staff_console' && (
            <StaffConsoleView
              role={effectiveRole}
              staffProfile={activeProfile}
              currency={currency}
              settings={effectiveSettings}
              liveFx={effectiveLiveFx}
              fxCache={fxCache}
              integrationConfig={integrationConfig}
              vessels={mergedVessels}
              aisStatus={aisStatus}
              isLiveFirestoreMode={isLiveFirestoreMode}
              vehicles={vehicles}
              users={users}
              sourcingRequests={sourcingRequests}
              quotations={quotations}
              orders={orders}
              messages={messages}
              documents={documents}
              auditLogs={auditLogs}
              inquiries={cloudInquiries}
              financeRecords={cloudFinanceRecords}
              hrEmployees={cloudHrEmployees}
              hrLeaveRequests={cloudHrLeaveRequests}
              teamTasks={cloudTeamTasks}
              teamMessages={cloudTeamMessages}
              salesTargets={cloudSalesTargets}
              staffInvitations={cloudStaffInvitations}
              landingContent={landingContent}
              testimonials={testimonials}
              onRefreshFx={handleManualFxRefresh}
              onSaveFxMargins={async (globalMarginPct, currencyMargins) => {
                const baseRates =
                  effectiveLiveFx.rawRates ||
                  fxCache?.rates ||
                  liveFx.rates ||
                  effectiveSettings.exchangeRates;
                await saveExchangeRateCache({
                  base: 'USD',
                  rates: baseRates,
                  jpyRates: fxCache?.jpyRates || liveFx.jpyRates || { JPY: 1 },
                  supportedCount: Object.keys(baseRates).length,
                  globalMarginPct,
                  currencyMargins,
                  provider:
                    fxCache?.provider ||
                    liveFx.provider ||
                    'ExchangeRate-API (open.er-api.com)',
                  attributionUrl:
                    fxCache?.attributionUrl || 'https://www.exchangerate-api.com',
                  updatedAt:
                    fxCache?.updatedAt || liveFx.updatedAt || new Date().toISOString(),
                  nextUpdateAt: fxCache?.nextUpdateAt || liveFx.nextUpdateAt || '',
                  jpyUpdatedAt: fxCache?.jpyUpdatedAt || liveFx.jpyUpdatedAt || '',
                  lastSyncStatus: 'ok',
                  lastError: '',
                });
                notify('Currency margins saved and applied across the portal');
              }}
              onSaveIntegrationConfig={async (next) => {
                await saveApiIntegrationConfig(next);
                setIntegrationConfig(next);
                notify('API integration configuration saved');
              }}
              onSaveVessel={async (input, existingId) => {
                await saveVessel(input, existingId);
                notify(
                  existingId
                    ? `Updated vessel ${input.name} (MMSI ${input.mmsi})`
                    : `Registered vessel ${input.name} (MMSI ${input.mmsi}) for AIS tracking`
                );
              }}
              onDeleteVessel={async (vesselId) => {
                await deleteVessel(vesselId);
                notify('Removed vessel from tracking roster');
              }}
              onManualVesselUpdate={async (params) => {
                await updateVesselManualUpdate(params);
                notify(`Saved manual coordinator update for ${params.vessel.name}`);
              }}
              onAssignOrderToVessel={async (order, vessel) => {
                await updateOrderLogistics({
                  order,
                  milestone:
                    order.milestone === 'customer_approved' ||
                    order.milestone === 'vehicle_purchased'
                      ? 'shipment_booked'
                      : order.milestone,
                  vesselName: vessel.name,
                  vesselId: vessel.id,
                  vesselMmsi: vessel.mmsi,
                  voyageNumber: vessel.voyageNumber || order.voyageNumber,
                  blNumber: order.blNumber,
                  etdDate: order.etdDate,
                  etaDate: vessel.etaManual || vessel.etaReported || order.etaDate,
                  scheduleIsEstimate: order.scheduleIsEstimate,
                  actorRole: effectiveRole,
                });
                notify(`Assigned ${order.orderNumber} to vessel ${vessel.name} (MMSI ${vessel.mmsi})`);
              }}
              onRefreshAisStatus={refreshAisTracking}
              onPersistLiveAisToFirestore={handlePersistLiveAisToFirestore}
              onNotify={notify}
              onExitConsole={() => setActiveView('home')}
              onSignOut={() => void handleSignOut()}
              onOpenStaffLogin={() => {
                setAuthError('');
                setLoginModalOpen(true);
              }}
              onUpdateInquiry={async (inquiryId, updates) => {
                await updateInquiryStaff(inquiryId, updates);
                notify('Lead status & CRM notes saved');
              }}
              onCreateFinanceRecord={async (input) => {
                await createFinanceRecord(input);
                notify(`Finance record ${input.referenceCode} saved`);
              }}
              onUpdateFinanceStatus={async (id, updates) => {
                await updateFinanceRecordStatus(id, updates);
                notify('Finance status updated & logged to Audit Trail');
              }}
              onDeleteFinanceRecord={async (id) => {
                await deleteFinanceRecord(id);
                notify('Finance record deleted');
              }}
              onSaveHrEmployee={async (input, existingId) => {
                await saveHrEmployee(input, existingId);
                notify(existingId ? 'Employee updated' : `Added ${input.fullName} to HR directory`);
              }}
              onDeleteHrEmployee={async (id) => {
                await deleteHrEmployee(id);
                notify('Employee record deleted');
              }}
              onCreateHrLeave={async (input) => {
                await createHrLeaveRequest(input);
                notify('Leave request submitted');
              }}
              onReviewHrLeave={async (id, status, reasonNote) => {
                await reviewHrLeaveRequest(
                  id,
                  status,
                  activeProfile?.displayName || 'HR Manager',
                  reasonNote
                );
                notify(`Leave request ${status} & logged to Audit Trail`);
              }}
              onCreateTeamTask={async (input) => {
                await createTeamTask(input);
                notify('Team task created');
              }}
              onUpdateTeamTaskStatus={async (id, status) => {
                await updateTeamTaskStatus(id, status);
                notify('Task status updated');
              }}
              onUpdateTeamTaskDetails={async (id, updates) => {
                await updateTeamTaskDetails(id, updates);
                notify('Task updated & rescheduled');
              }}
              onDeleteTeamTask={async (id) => {
                await deleteTeamTask(id);
                notify('Task deleted');
              }}
              onPostTeamMessage={async (channel, body) => {
                if (!activeProfile) return;
                await postTeamChannelMessage({
                  channel,
                  senderUid: activeProfile.uid,
                  senderName: activeProfile.displayName,
                  senderRole: activeProfile.role,
                  body,
                });
              }}
              onSaveSalesTarget={async (input, existingId) => {
                await saveSalesTarget(input, existingId);
                notify(`Sales target saved for ${input.staffName}`);
              }}
              onDeleteSalesTarget={async (id) => {
                await deleteSalesTarget(id);
                notify('Sales target removed');
              }}
              onSaveBankingDetails={async (next, verificationReason) => {
                await saveBankingDetailsProtected(next, verificationReason);
                setSettings(next);
                notify('Verified corporate banking details updated & logged to Audit Trail');
              }}
              onSaveLandingContent={async (next) => {
                await saveLandingContent(next);
                setLandingContent(next);
                notify('Landing page CMS & SEO settings published live');
              }}
              onSaveTestimonial={async (input, existingId) => {
                await saveTestimonial(input, existingId);
                notify(existingId ? 'Testimonial updated' : 'Verified customer review saved');
              }}
              onDeleteTestimonial={async (id) => {
                await deleteTestimonial(id);
                notify('Customer review deleted');
              }}
              onAttachSourcingOption={async (req, opt: SourcingOption) => {
                const nextOptions = [...(req.options || []), opt];
                await updateSourcingRequestStaff(req.id, {
                  assignedStaffId: activeProfile?.uid || '',
                  assignedStaffName: activeProfile?.displayName || 'Export Desk',
                  status: 'options_sent',
                  options: nextOptions,
                  notes: req.notes,
                });
                notify(`Shortlisted option attached to ${req.requestCode}`);
              }}
              onCreateQuotation={async (input) => {
                const lockedRate =
                  effectiveSettings.exchangeRates[input.currency] ||
                  (input.currency === 'USD' ? 1 : undefined);
                const lockedRateDate = effectiveLiveFx.updatedAt || new Date().toISOString();
                const qNum = await createQuotation({
                  ...input,
                  lockedExchangeRate: lockedRate,
                  lockedCurrency: input.currency,
                  lockedRateDate,
                  preparedByStaffId: activeProfile?.uid || '',
                  preparedByName: activeProfile?.displayName || 'Export Desk',
                });
                notify(`Issued Quotation ${qNum} to ${input.customerCompany}`);
              }}
              onConvertQuoteToOrder={async (quotation) => {
                const fallbackRate =
                  effectiveSettings.exchangeRates[quotation.currency] ||
                  (quotation.currency === 'USD' ? 1 : undefined);
                const lockedRate = quotation.lockedExchangeRate || fallbackRate;
                const lockedCurrency = quotation.lockedCurrency || quotation.currency;
                const lockedRateDate =
                  quotation.lockedRateDate || effectiveLiveFx.updatedAt || new Date().toISOString();
                const orderNumber = await convertQuotationToOrder(
                  quotation,
                  'auction_listing',
                  lockedRate
                    ? { rate: lockedRate, currency: lockedCurrency, date: lockedRateDate }
                    : undefined
                );
                notify(`Converted ${quotation.quoteNumber} into Export Order ${orderNumber}`);
              }}
              onPlaceAuctionBid={async (order, bidAmountUsd) => {
                if (order.authorizedMaxBidUsd > 0 && bidAmountUsd > order.authorizedMaxBidUsd) {
                  return {
                    ok: false,
                    error: `BLOCKED: Bid $${bidAmountUsd.toLocaleString()} exceeds customer-authorized Max Bid Ceiling ($${order.authorizedMaxBidUsd.toLocaleString()} USD).`,
                  };
                }
                return placeAuctionBidWithGuard({
                  order,
                  bidAmountUsd,
                  actorRole: effectiveRole,
                });
              }}
              onUpdateOrderLogistics={async ({
                order,
                milestone,
                vesselName,
                voyageNumber,
                blNumber,
                etdDate,
                etaDate,
                scheduleIsEstimate,
              }) => {
                await updateOrderLogistics({
                  order,
                  milestone,
                  vesselName,
                  voyageNumber,
                  blNumber,
                  etdDate,
                  etaDate,
                  scheduleIsEstimate,
                  actorRole: effectiveRole,
                });
                notify(`Updated vessel & milestone for ${order.orderNumber}`);
              }}
              onPostOrderMessage={async ({ order, body, isInternalStaffOnly }) => {
                if (!activeProfile) return;
                await postOrderMessage({
                  orderId: order.id,
                  customerId: order.customerId,
                  senderUid: activeProfile.uid,
                  senderName: activeProfile.displayName,
                  senderRole: activeProfile.role,
                  body,
                  isInternalStaffOnly,
                });
                notify(
                  isInternalStaffOnly
                    ? 'Internal staff note posted (hidden from customer)'
                    : 'Customer-visible update sent'
                );
              }}
              onArchiveVehicle={async (vehicle) => {
                const nextStatus = vehicle.status === 'archived' ? 'available' : 'archived';
                if (persistedVehicleIds.has(vehicle.id)) {
                  await updateVehicleStatus(vehicle, nextStatus);
                }
                notify(
                  nextStatus === 'archived'
                    ? `Archived ${vehicle.stockCode}`
                    : `Restored ${vehicle.stockCode} to catalog`
                );
              }}
              onDeleteVehicle={async (vehicleId) => {
                if (persistedVehicleIds.has(vehicleId)) {
                  await deleteVehicle(vehicleId);
                }
                notify('Vehicle archived');
              }}
              onCreateDocument={async (input) => {
                await createExportDocument({
                  ...input,
                  uploadedByName: activeProfile?.displayName || 'Operations Desk',
                });
                notify(`Uploaded ${input.title}`);
              }}
              onToggleDocVisibility={async (docRecord, nextVisible) => {
                await toggleDocumentVisibility(docRecord, nextVisible);
                notify(
                  nextVisible
                    ? `Released "${docRecord.title}" to Customer Vault`
                    : `Restricted "${docRecord.title}" to Staff-Only`
                );
              }}
              onDeleteDocument={async (docId) => {
                await deleteExportDocument(docId);
                notify('Document archived');
              }}
              onUpdateUserRole={async (uid, updates) => {
                const targetUser = users.find((u) => u.uid === uid);
                await adminUpdateUser(uid, updates, targetUser?.email);
                if (targetUser) {
                  await syncUserRoleChangeToHr({
                    user: targetUser,
                    updates,
                    existingEmployees: cloudHrEmployees,
                    actorRole: effectiveRole,
                    actorName: activeProfile?.displayName || activeProfile?.email || 'Admin',
                  });
                }
                notify(
                  updates.accountStatus === 'suspended'
                    ? 'Employee account immediately suspended & synced with HR'
                    : isStaffRole(updates.role)
                      ? `Updated access profile (${updates.role.toUpperCase()}) & synced with HR`
                      : `Updated access profile (${updates.role.toUpperCase()})`
                );
              }}
              onCreateStaffInvitation={async (input) => {
                await createStaffInvitation(input);
                notify(`Employee invitation provisioned for ${input.officialEmail}`);
              }}
              onRevokeStaffInvitation={async (inviteId) => {
                const inv = cloudStaffInvitations.find((i) => i.id === inviteId);
                await revokeStaffInvitation(inviteId, inv?.officialEmail);
                notify('Employee invitation revoked');
              }}
              onSaveSettings={async (next) => {
                await saveCompanySettings(next);
                notify('Company settings saved');
              }}
              onSeedDatabase={async () => {
                await seedFullTradeDatabase();
                notify('Database initialized');
              }}
              onClearSampleData={async () => {
                await clearSampleTradeData();
                notify('Sample records archived');
              }}
            />
          )}
        </main>

        {activeView !== 'staff_console' && activeView !== 'customer_portal' && (
          <>
            <Footer
              settings={effectiveSettings}
              landingContent={landingContent}
              onNavigateView={handleNavigateView}
              onOpenPolicy={(policy) => setActivePolicy(policy)}
            />

            <FloatingUtilities
              whatsappPhone={
                effectiveSettings.whatsappNumber ||
                effectiveSettings.whatsappPhone ||
                landingContent.contactWhatsapp ||
                ''
              }
            />
          </>
        )}

        {/* Vehicle Detail Modal */}
        {selectedVehicle && (
          <VehicleDetailModal
            vehicle={selectedVehicle}
            currency={currency}
            defaultPortId={selectedPortId}
            settings={effectiveSettings}
            isCompared={compareIds.includes(selectedVehicle.id)}
            canImportToFirestore={canImportToFirestore}
            onImportLiveLot={(lot) => {
              setSelectedVehicle(null);
              setImportingLiveLot(lot);
            }}
            onToggleCompare={handleToggleCompare}
            onClose={() => setSelectedVehicle(null)}
            onOpenProforma={({ vehicle, cif }) => {
              setSelectedVehicle(null);
              openProformaForVehicle({ vehicle, cif });
            }}
            onOpenInquiry={({ vehicle, portId, shippingMethod, includeInsurance }) => {
              setSelectedVehicle(null);
              setQuickQuoteConfig({
                vehicleId: vehicle.id,
                portId,
                shippingMethod,
                includeInsurance,
              });
            }}
            onStartBidRequest={handleStartBidRequest}
          />
        )}

        {/* Staff Direct Live Auction Lot Import Modal */}
        {importingLiveLot && (
          <AdminVehicleModal
            vehicle={importingLiveLot}
            jpyRate={
              effectiveSettings.exchangeRates?.JPY && effectiveSettings.exchangeRates.JPY > 0
                ? effectiveSettings.exchangeRates.JPY
                : 152
            }
            isImportMode
            onClose={() => setImportingLiveLot(null)}
            onSaved={(msg) => notify(msg)}
          />
        )}

        {/* Side-by-Side Comparison Matrix Modal */}
        {compareOpen && compareVehiclesList.length > 0 && (
          <ComparisonModal
            vehicles={compareVehiclesList}
            currency={currency}
            portId={selectedPortId}
            settings={effectiveSettings}
            onRemove={(id) => {
              setCompareIds((prev) => {
                const next = prev.filter((x) => x !== id);
                if (next.length === 0) setCompareOpen(false);
                return next;
              });
            }}
            onClearAll={() => {
              setCompareIds([]);
              setCompareOpen(false);
            }}
            onViewVehicle={(v) => setSelectedVehicle(v)}
            onOpenProforma={({ vehicle, cif }) => openProformaForVehicle({ vehicle, cif })}
            onClose={() => setCompareOpen(false)}
          />
        )}

        {/* Printable A4 Proforma Invoice Modal */}
        {proformaDraft && (
          <ProformaInvoiceModal
            draft={proformaDraft}
            settings={effectiveSettings}
            onClose={() => setProformaDraft(null)}
          />
        )}

        {/* Quick Inquiry / Shipping Quote Modal */}
        {quickQuoteConfig && (
          <QuickQuoteModal
            vehicles={[
              ...vehicles,
              ...Object.values(liveLotMap).filter(
                (lv) => !vehicles.some((v) => v.id === lv.id)
              ),
            ]}
            persistedVehicleIds={persistedVehicleIds}
            currency={currency}
            settings={effectiveSettings}
            defaultVehicleId={quickQuoteConfig.vehicleId}
            initialPortId={quickQuoteConfig.portId || selectedPortId}
            initialShippingMethod={quickQuoteConfig.shippingMethod}
            initialIncludeInsurance={quickQuoteConfig.includeInsurance}
            onClose={() => setQuickQuoteConfig(null)}
            onTrackOrder={(code) => {
              setTrackerInitialCode(code);
              setActiveView('track');
            }}
            onOpenProforma={(p) => {
              setQuickQuoteConfig(null);
              const cif = calculateCif({
                fobUsd: p.vehicle.fobPriceUsd,
                volumeM3: p.vehicle.volumeM3,
                portId: p.portId,
                shippingMethod: p.shippingMethod,
                includeInsurance: p.includeInsurance,
              });
              openProformaForVehicle({
                vehicle: p.vehicle,
                cif,
                consigneeName: p.consigneeName,
                consigneePhone: p.consigneePhone,
                consigneeEmail: p.consigneeEmail,
                trackingCode: p.trackingCode,
              });
            }}
          />
        )}

        {/* Workflow Disclosure Modal (accessible internally only, never from public header) */}
        {workflowModalOpen && (
          <WorkflowStatusModal
            settings={effectiveSettings}
            onClose={() => setWorkflowModalOpen(false)}
          />
        )}

        {/* Legal Policies Modal */}
        {activePolicy && (
          <LegalPolicyModal
            policy={activePolicy}
            settings={effectiveSettings}
            contactEmail={landingContent.contactEmail}
            contactAddress={landingContent.contactAddress}
            onClose={() => setActivePolicy(null)}
          />
        )}

        {/* Single Universal Login & Sign Up Modal */}
        {loginModalOpen && (
          <UniversalLoginModal
            initialMode={loginModalMode}
            isAuthenticated={Boolean(firebaseUser)}
            needsProfileCompletion={needsProfileCompletion}
            currentEmail={firebaseUser?.email || ''}
            currentDisplayName={firebaseUser?.displayName || ''}
            userProfile={activeProfile}
            authError={authError}
            isSigningIn={isSigningIn}
            onEmailSignUp={handleEmailSignUp}
            onEmailSignIn={handleEmailSignIn}
            onResetPassword={handleResetPassword}
            onGoogleSignIn={handleUniversalGoogleSignIn}
            onCompleteBuyerProfile={handleCompleteBuyerProfile}
            onClearError={() => setAuthError('')}
            onClose={() => {
              setLoginModalOpen(false);
              setAuthError('');
            }}
          />
        )}

        {/* Non-blocking Toast */}
        {toast && (
          <div className="no-print auzio-toast-in fixed top-5 right-5 z-50 max-w-md bg-[#0B1B33] text-white border border-white/15 rounded-xl shadow-xl px-4 py-3 flex items-center gap-3 text-[13px]">
            <CheckCircle2 className="w-4 h-4 text-[#C8102E] shrink-0" strokeWidth={1.75} />
            <span className="leading-snug">{toast}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Dismiss notification"
              className="text-[#CBD5E1] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </div>
        )}
      </div>
    </ErrorBoundary>
  );
}
