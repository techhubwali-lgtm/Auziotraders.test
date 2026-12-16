import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getNotificationSoundEnabled,
  installAudioUnlockListeners,
  playNotificationSound,
  setNotificationSoundEnabled,
  unlockNotificationAudio,
} from '../utils/notificationSound';
import type {
  ExportOrder,
  Inquiry,
  OrderMessage,
  Quotation,
  SourcingRequest,
  TeamChannelId,
  TeamChannelMessage,
  UserProfile,
  UserRole,
} from '../types/portal';

export type LiveNotificationKind = 'order' | 'request' | 'message';

export type LiveNotificationDestination =
  | 'orders'
  | 'crm'
  | 'auctions'
  | 'messages';

export interface LiveNotificationItem {
  id: string;
  kind: LiveNotificationKind;
  category: string;
  title: string;
  detail: string;
  timestampMs: number;
  destination: LiveNotificationDestination;
  targetOrderId?: string;
  targetChannel?: TeamChannelId;
  targetDmUid?: string;
  isLive: true;
}

export interface LiveToastItem extends LiveNotificationItem {
  toastId: string;
}

interface UseRealtimeNotificationsParams {
  enabled: boolean;
  role: UserRole;
  currentUser: UserProfile | null;
  /** Already-live Firestore arrays from App.tsx (avoids opening duplicate onSnapshot listeners) */
  scopedOrders: ExportOrder[];
  inquiries: Inquiry[];
  sourcingRequests: SourcingRequest[];
  quotations: Quotation[];
  orderMessages: OrderMessage[];
  teamMessages: TeamChannelMessage[];
}

const MAX_LIVE_FEED_ITEMS = 40;
const MAX_VISIBLE_TOASTS = 3;
const TOAST_AUTO_DISMISS_MS = 5000;
const INITIAL_HYDRATION_GRACE_MS = 2500;

function toTimestampMs(val: unknown): number {
  if (!val) return Date.now();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? Date.now() : parsed;
  }
  if (typeof val === 'object' && val !== null) {
    const maybeTs = val as { toMillis?: () => number; seconds?: number };
    if (typeof maybeTs.toMillis === 'function') return maybeTs.toMillis();
    if (typeof maybeTs.seconds === 'number') return maybeTs.seconds * 1000;
  }
  return Date.now();
}

function isCompanyWideNotificationRole(role: UserRole): boolean {
  return (
    role === 'owner' ||
    role === 'admin' ||
    role === 'sub_admin' ||
    role === 'management' ||
    role === 'manager' ||
    role === 'sales_manager' ||
    role === 'operations'
  );
}

function isSalesTeamNotificationRole(role: UserRole): boolean {
  return role === 'team_lead' || role === 'sales';
}

export function useRealtimeNotifications({
  enabled,
  role,
  currentUser,
  scopedOrders,
  inquiries,
  sourcingRequests,
  quotations,
  orderMessages,
  teamMessages,
}: UseRealtimeNotificationsParams) {
  const [liveItems, setLiveItems] = useState<LiveNotificationItem[]>([]);
  const [liveToasts, setLiveToasts] = useState<LiveToastItem[]>([]);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => getNotificationSoundEnabled());

  const seenKeysRef = useRef<Set<string>>(new Set());
  const mountTimeMsRef = useRef<number>(Date.now());
  const armedAfterMsRef = useRef<number>(Date.now() + INITIAL_HYDRATION_GRACE_MS);
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const scopedOrderIdsRef = useRef<Set<string>>(new Set());
  const soundEnabledRef = useRef<boolean>(soundEnabled);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    const nextIds = new Set<string>();
    for (const o of scopedOrders) {
      if (o?.id) nextIds.add(o.id);
    }
    scopedOrderIdsRef.current = nextIds;
  }, [scopedOrders]);

  useEffect(() => {
    installAudioUnlockListeners();
  }, []);

  const dismissToast = useCallback((toastId: string) => {
    const existingTimer = toastTimersRef.current.get(toastId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      toastTimersRef.current.delete(toastId);
    }
    setLiveToasts((prev) => prev.filter((t) => t.toastId !== toastId));
  }, []);

  const pushLiveNotification = useCallback((item: LiveNotificationItem) => {
    setLiveItems((prev) => {
      if (prev.some((existing) => existing.id === item.id)) {
        return prev;
      }
      return [item, ...prev].slice(0, MAX_LIVE_FEED_ITEMS);
    });

    const toastId = `${item.id}-${Date.now()}`;
    const toast: LiveToastItem = { ...item, toastId };

    setLiveToasts((prev) => [toast, ...prev].slice(0, MAX_VISIBLE_TOASTS));

    const timer = setTimeout(() => {
      toastTimersRef.current.delete(toastId);
      setLiveToasts((prev) => prev.filter((t) => t.toastId !== toastId));
    }, TOAST_AUTO_DISMISS_MS);
    toastTimersRef.current.set(toastId, timer);

    if (soundEnabledRef.current) {
      playNotificationSound();
    }
  }, []);

  const toggleSound = useCallback(() => {
    void unlockNotificationAudio();
    setSoundEnabled((prev) => {
      const next = !prev;
      setNotificationSoundEnabled(next);
      return next;
    });
  }, []);

  const testSound = useCallback(() => {
    void unlockNotificationAudio();
    playNotificationSound({ force: true });
  }, []);

  // Clear pending toast timers on unmount
  useEffect(() => {
    return () => {
      for (const timer of toastTimersRef.current.values()) {
        clearTimeout(timer);
      }
      toastTimersRef.current.clear();
    };
  }, []);

  const currentUid = currentUser?.uid || '';

  // Reset tracking cleanly when user, role, or enabled state changes so initial snapshots never chime
  useEffect(() => {
    seenKeysRef.current = new Set();
    const now = Date.now();
    mountTimeMsRef.current = now;
    armedAfterMsRef.current = now + INITIAL_HYDRATION_GRACE_MS;
  }, [enabled, role, currentUid]);

  const shouldEmitLiveAlert = useCallback((rawCreatedAt: unknown): boolean => {
    const now = Date.now();
    if (now < armedAfterMsRef.current) {
      return false;
    }
    if (!rawCreatedAt) {
      // Optimistic local write before serverTimestamp resolves
      return true;
    }
    return toTimestampMs(rawCreatedAt) >= mountTimeMsRef.current - 15_000;
  }, []);

  // 1. Orders (reusing live App.tsx orders array — 0 extra Firestore reads)
  useEffect(() => {
    if (!enabled || !currentUid || role === 'visitor') return;
    const companyWide = isCompanyWideNotificationRole(role);
    const salesOrLead = isSalesTeamNotificationRole(role);
    if (!companyWide && !salesOrLead) return;

    for (const ord of scopedOrders) {
      if (!ord?.id) continue;
      const key = `orders:${ord.id}`;
      if (seenKeysRef.current.has(key)) continue;
      seenKeysRef.current.add(key);

      if (!shouldEmitLiveAlert(ord.createdAt)) continue;
      if (ord.archived) continue;

      const orderNum = ord.orderNumber || ord.id;
      const customerName = ord.customerName || 'Client';
      const vehicleTitle = ord.vehicleTitle || 'Export Vehicle';
      pushLiveNotification({
        id: `live-order-${ord.id}`,
        kind: 'order',
        category: 'New Order',
        title: `New Order ${orderNum}`,
        detail: `${customerName} · ${vehicleTitle}`,
        timestampMs: toTimestampMs(ord.createdAt),
        destination: 'orders',
        targetOrderId: ord.id,
        isLive: true,
      });
    }
  }, [enabled, role, currentUid, scopedOrders, shouldEmitLiveAlert, pushLiveNotification]);

  // 2a. Inquiries / Reservations
  useEffect(() => {
    if (!enabled || !currentUid || role === 'visitor') return;
    const companyWide = isCompanyWideNotificationRole(role);
    const salesOrLead = isSalesTeamNotificationRole(role);
    if (!companyWide && !salesOrLead) return;

    for (const inq of inquiries) {
      if (!inq?.id) continue;
      const key = `inquiries:${inq.id}`;
      if (seenKeysRef.current.has(key)) continue;
      seenKeysRef.current.add(key);

      if (!shouldEmitLiveAlert(inq.createdAt)) continue;
      if (inq.archived) continue;

      const buyer = inq.buyerName || 'Customer';
      const vehicle = inq.vehicleTitle || 'Vehicle Inquiry';
      const isReservation = inq.type === 'reservation';
      pushLiveNotification({
        id: `live-inquiry-${inq.id}`,
        kind: 'request',
        category: isReservation ? 'Reservation Request' : 'Quote Request',
        title: isReservation ? 'New Vehicle Reservation Request' : 'New Quote Request',
        detail: `${buyer} · ${vehicle}`,
        timestampMs: toTimestampMs(inq.createdAt),
        destination: 'crm',
        isLive: true,
      });
    }
  }, [enabled, role, currentUid, inquiries, shouldEmitLiveAlert, pushLiveNotification]);

  // 2b. Vehicle Sourcing Requests
  useEffect(() => {
    if (!enabled || !currentUid || role === 'visitor') return;
    const companyWide = isCompanyWideNotificationRole(role);
    const salesOrLead = isSalesTeamNotificationRole(role);
    if (!companyWide && !salesOrLead) return;

    for (const req of sourcingRequests) {
      if (!req?.id) continue;
      const key = `sourcingRequests:${req.id}`;
      if (seenKeysRef.current.has(key)) continue;
      seenKeysRef.current.add(key);

      if (!shouldEmitLiveAlert(req.createdAt)) continue;
      if ((req as { archived?: boolean }).archived) continue;

      const customer = req.customerName || 'Client';
      const vehicleSummary = [req.make, req.model].filter(Boolean).join(' ') || 'Custom Vehicle';
      pushLiveNotification({
        id: `live-request-${req.id}`,
        kind: 'request',
        category: 'Vehicle Request',
        title: `New Vehicle Request${req.requestCode ? ` (${req.requestCode})` : ''}`,
        detail: `${customer} · ${vehicleSummary}`,
        timestampMs: toTimestampMs(req.createdAt),
        destination: 'auctions',
        isLive: true,
      });
    }
  }, [enabled, role, currentUid, sourcingRequests, shouldEmitLiveAlert, pushLiveNotification]);

  // 2c. Quotations
  useEffect(() => {
    if (!enabled || !currentUid || role === 'visitor') return;
    const companyWide = isCompanyWideNotificationRole(role);
    const salesOrLead = isSalesTeamNotificationRole(role);
    if (!companyWide && !salesOrLead) return;

    for (const quote of quotations) {
      if (!quote?.id) continue;
      const key = `quotations:${quote.id}`;
      if (seenKeysRef.current.has(key)) continue;
      seenKeysRef.current.add(key);

      if (!shouldEmitLiveAlert(quote.createdAt)) continue;
      if ((quote as { archived?: boolean }).archived) continue;

      const customer = quote.customerName || 'Client';
      const vehicle = quote.vehicleTitle || quote.quoteNumber || 'Vehicle Quote';
      pushLiveNotification({
        id: `live-quote-${quote.id}`,
        kind: 'request',
        category: 'Quote Request',
        title: `New Quote Request${quote.quoteNumber ? ` (${quote.quoteNumber})` : ''}`,
        detail: `${customer} · ${vehicle}`,
        timestampMs: toTimestampMs(quote.createdAt),
        destination: 'crm',
        isLive: true,
      });
    }
  }, [enabled, role, currentUid, quotations, shouldEmitLiveAlert, pushLiveNotification]);

  // 3a. Team Messages
  useEffect(() => {
    if (!enabled || !currentUid || role === 'visitor') return;
    const companyWide = isCompanyWideNotificationRole(role);
    const salesOrLead = isSalesTeamNotificationRole(role);
    if (!companyWide && !salesOrLead && role !== 'accounts' && role !== 'hr') return;

    for (const msg of teamMessages) {
      if (!msg?.id) continue;
      const key = `teamMessages:${msg.id}`;
      if (seenKeysRef.current.has(key)) continue;
      seenKeysRef.current.add(key);

      if (!shouldEmitLiveAlert(msg.createdAt)) continue;
      if (!msg.body) continue;
      if (msg.senderUid && msg.senderUid === currentUid) continue;

      if (msg.channel === 'direct') {
        if (msg.dmRecipientUid !== currentUid) continue;
      } else if (salesOrLead) {
        if (msg.channel !== 'general' && msg.channel !== 'sales') continue;
      }

      const senderName = msg.senderName || 'Team Member';
      const preview = msg.body.length > 90 ? `${msg.body.slice(0, 90)}…` : msg.body;
      const channelLabel =
        msg.channel === 'direct' ? 'Direct Message' : `#${msg.channel || 'general'}`;

      pushLiveNotification({
        id: `live-team-msg-${msg.id}`,
        kind: 'message',
        category: channelLabel,
        title: `New Message from ${senderName}`,
        detail: preview,
        timestampMs: toTimestampMs(msg.createdAt),
        destination: 'messages',
        targetChannel: msg.channel === 'direct' ? undefined : (msg.channel as TeamChannelId),
        targetDmUid: msg.channel === 'direct' ? msg.senderUid : undefined,
        isLive: true,
      });
    }
  }, [enabled, role, currentUid, teamMessages, shouldEmitLiveAlert, pushLiveNotification]);

  // 3b. Order Messages
  useEffect(() => {
    if (!enabled || !currentUid || role === 'visitor') return;
    const companyWide = isCompanyWideNotificationRole(role);
    const salesOrLead = isSalesTeamNotificationRole(role);
    if (!companyWide && !salesOrLead && role !== 'accounts' && role !== 'hr') return;

    for (const msg of orderMessages) {
      if (!msg?.id) continue;
      const key = `orderMessages:${msg.id}`;
      if (seenKeysRef.current.has(key)) continue;
      seenKeysRef.current.add(key);

      if (!shouldEmitLiveAlert(msg.createdAt)) continue;
      if (!msg.body) continue;
      if (msg.senderUid && msg.senderUid === currentUid) continue;

      if (salesOrLead && msg.orderId && !scopedOrderIdsRef.current.has(msg.orderId)) {
        continue;
      }

      const senderName = msg.senderName || 'Client';
      const preview = msg.body.length > 90 ? `${msg.body.slice(0, 90)}…` : msg.body;

      pushLiveNotification({
        id: `live-order-msg-${msg.id}`,
        kind: 'message',
        category: 'Order Message',
        title: `New Message from ${senderName}`,
        detail: preview,
        timestampMs: toTimestampMs(msg.createdAt),
        destination: 'orders',
        targetOrderId: msg.orderId,
        isLive: true,
      });
    }
  }, [enabled, role, currentUid, orderMessages, shouldEmitLiveAlert, pushLiveNotification]);

  return {
    liveItems,
    liveToasts,
    dismissToast,
    soundEnabled,
    toggleSound,
    testSound,
  };
}
