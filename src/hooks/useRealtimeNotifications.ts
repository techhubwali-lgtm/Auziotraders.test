import { collection, onSnapshot, query, where, type DocumentData, type Query, type Unsubscribe } from 'firebase/firestore';
import { useCallback, useEffect, useRef, useState } from 'react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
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
  /** Visible scoped orders for checking orderMessage relevance for Sales Reps & Team Leads */
  scopedOrders: ExportOrder[];
}

const MAX_LIVE_FEED_ITEMS = 40;
const MAX_VISIBLE_TOASTS = 3;
const TOAST_AUTO_DISMISS_MS = 5000;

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
}: UseRealtimeNotificationsParams) {
  const [liveItems, setLiveItems] = useState<LiveNotificationItem[]>([]);
  const [liveToasts, setLiveToasts] = useState<LiveToastItem[]>([]);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => getNotificationSoundEnabled());

  const seenKeysRef = useRef<Set<string>>(new Set());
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

  const pushLiveNotification = useCallback(
    (item: LiveNotificationItem) => {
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
    },
    []
  );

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

  useEffect(() => {
    if (!enabled || !currentUid || role === 'visitor') {
      return;
    }

    const companyWide = isCompanyWideNotificationRole(role);
    const salesOrLead = isSalesTeamNotificationRole(role);

    // Reset seen IDs cleanly when user or role switches so initial snapshots never chime
    seenKeysRef.current = new Set();

    const unsubs: Unsubscribe[] = [];

    const attachAddedListener = (
      collectionName: string,
      q: Query<DocumentData>,
      onAdded: (docId: string, data: DocumentData) => void
    ) => {
      let initialized = false;
      const unsub = onSnapshot(
        q,
        (snapshot) => {
          if (!initialized) {
            for (const docSnap of snapshot.docs) {
              seenKeysRef.current.add(`${collectionName}:${docSnap.id}`);
            }
            initialized = true;
            return;
          }

          for (const change of snapshot.docChanges()) {
            if (change.type !== 'added') continue;
            const key = `${collectionName}:${change.doc.id}`;
            if (seenKeysRef.current.has(key)) continue;
            seenKeysRef.current.add(key);
            onAdded(change.doc.id, change.doc.data());
          }
        },
        (error) => {
          try {
            handleFirestoreError(error, OperationType.LIST, collectionName);
          } catch {
            // Logged cleanly without crashing UI
          }
        }
      );
      unsubs.push(unsub);
    };

    const handleNewOrder = (docId: string, raw: DocumentData) => {
      const ord = raw as Partial<ExportOrder>;
      if (ord.archived) return;
      const orderNum = ord.orderNumber || docId;
      const customerName = ord.customerName || 'Client';
      const vehicleTitle = ord.vehicleTitle || 'Export Vehicle';
      pushLiveNotification({
        id: `live-order-${docId}`,
        kind: 'order',
        category: 'New Order',
        title: `New Order ${orderNum}`,
        detail: `${customerName} · ${vehicleTitle}`,
        timestampMs: toTimestampMs(ord.createdAt),
        destination: 'orders',
        targetOrderId: docId,
        isLive: true,
      });
    };

    const handleNewInquiry = (docId: string, raw: DocumentData) => {
      const inq = raw as Partial<Inquiry>;
      if (inq.archived) return;
      const buyer = inq.buyerName || 'Customer';
      const vehicle = inq.vehicleTitle || 'Vehicle Inquiry';
      const isReservation = inq.type === 'reservation';
      pushLiveNotification({
        id: `live-inquiry-${docId}`,
        kind: 'request',
        category: isReservation ? 'Reservation Request' : 'Quote Request',
        title: isReservation ? 'New Vehicle Reservation Request' : 'New Quote Request',
        detail: `${buyer} · ${vehicle}`,
        timestampMs: toTimestampMs(inq.createdAt),
        destination: 'crm',
        isLive: true,
      });
    };

    const handleNewSourcingRequest = (docId: string, raw: DocumentData) => {
      if (Boolean(raw.archived)) return;
      const req = raw as Partial<SourcingRequest>;
      const customer = req.customerName || 'Client';
      const vehicleSummary = [req.make, req.model].filter(Boolean).join(' ') || 'Custom Vehicle';
      pushLiveNotification({
        id: `live-request-${docId}`,
        kind: 'request',
        category: 'Vehicle Request',
        title: `New Vehicle Request${req.requestCode ? ` (${req.requestCode})` : ''}`,
        detail: `${customer} · ${vehicleSummary}`,
        timestampMs: toTimestampMs(req.createdAt),
        destination: 'auctions',
        isLive: true,
      });
    };

    const handleNewQuotation = (docId: string, raw: DocumentData) => {
      if (Boolean(raw.archived)) return;
      const quote = raw as Partial<Quotation>;
      const customer = quote.customerName || 'Client';
      const vehicle = quote.vehicleTitle || quote.quoteNumber || 'Vehicle Quote';
      pushLiveNotification({
        id: `live-quote-${docId}`,
        kind: 'request',
        category: 'Quote Request',
        title: `New Quote Request${quote.quoteNumber ? ` (${quote.quoteNumber})` : ''}`,
        detail: `${customer} · ${vehicle}`,
        timestampMs: toTimestampMs(quote.createdAt),
        destination: 'crm',
        isLive: true,
      });
    };

    const handleNewTeamMessage = (docId: string, raw: DocumentData) => {
      const msg = raw as Partial<TeamChannelMessage>;
      if (!msg.body) return;
      // Do not alert the sender about their own sent message
      if (msg.senderUid && msg.senderUid === currentUid) return;

      // Direct messages only notify the intended recipient
      if (msg.channel === 'direct') {
        if (msg.dmRecipientUid !== currentUid) return;
      } else if (salesOrLead) {
        // Sales Reps & Team Leads only get relevant team channels (general & sales)
        if (msg.channel !== 'general' && msg.channel !== 'sales') return;
      }

      const senderName = msg.senderName || 'Team Member';
      const preview = msg.body.length > 90 ? `${msg.body.slice(0, 90)}…` : msg.body;
      const channelLabel =
        msg.channel === 'direct' ? 'Direct Message' : `#${msg.channel || 'general'}`;

      pushLiveNotification({
        id: `live-team-msg-${docId}`,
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
    };

    const handleNewOrderMessage = (docId: string, raw: DocumentData) => {
      const msg = raw as Partial<OrderMessage>;
      if (!msg.body) return;
      // Do not alert the sender about their own message
      if (msg.senderUid && msg.senderUid === currentUid) return;

      // Role-relevant filtering: Sales Executive / Team Lead only alerted for messages on their/team's orders
      if (salesOrLead && msg.orderId && !scopedOrderIdsRef.current.has(msg.orderId)) {
        return;
      }

      const senderName = msg.senderName || 'Client';
      const preview = msg.body.length > 90 ? `${msg.body.slice(0, 90)}…` : msg.body;

      pushLiveNotification({
        id: `live-order-msg-${docId}`,
        kind: 'message',
        category: 'Order Message',
        title: `New Message from ${senderName}`,
        detail: preview,
        timestampMs: toTimestampMs(msg.createdAt),
        destination: 'orders',
        targetOrderId: msg.orderId,
        isLive: true,
      });
    };

    // 1. Orders
    if (companyWide) {
      attachAddedListener('orders', collection(db, 'orders'), handleNewOrder);
    } else if (salesOrLead) {
      attachAddedListener(
        'orders',
        query(collection(db, 'orders'), where('assignedRepUid', '==', currentUid)),
        handleNewOrder
      );
      if (role === 'team_lead') {
        attachAddedListener(
          'orders',
          query(collection(db, 'orders'), where('teamLeadUid', '==', currentUid)),
          handleNewOrder
        );
      }
    }

    // 2. Requests / Leads / Quotes (inquiries, sourcingRequests, quotations)
    if (companyWide) {
      attachAddedListener('inquiries', collection(db, 'inquiries'), handleNewInquiry);
      attachAddedListener('sourcingRequests', collection(db, 'sourcingRequests'), handleNewSourcingRequest);
      attachAddedListener('quotations', collection(db, 'quotations'), handleNewQuotation);
    } else if (salesOrLead) {
      attachAddedListener(
        'inquiries',
        query(collection(db, 'inquiries'), where('assignedRepUid', '==', currentUid)),
        handleNewInquiry
      );
      attachAddedListener(
        'sourcingRequests',
        query(collection(db, 'sourcingRequests'), where('assignedStaffId', '==', currentUid)),
        handleNewSourcingRequest
      );
      attachAddedListener(
        'quotations',
        query(collection(db, 'quotations'), where('preparedByStaffId', '==', currentUid)),
        handleNewQuotation
      );
      if (role === 'team_lead') {
        attachAddedListener(
          'inquiries',
          query(collection(db, 'inquiries'), where('teamLeadUid', '==', currentUid)),
          handleNewInquiry
        );
        attachAddedListener(
          'sourcingRequests',
          query(collection(db, 'sourcingRequests'), where('teamLeadUid', '==', currentUid)),
          handleNewSourcingRequest
        );
        attachAddedListener(
          'quotations',
          query(collection(db, 'quotations'), where('teamLeadUid', '==', currentUid)),
          handleNewQuotation
        );
      }
    }

    // 3. Messages / Chat (teamMessages + orderMessages)
    if (companyWide || salesOrLead || role === 'accounts' || role === 'hr') {
      attachAddedListener('teamMessages', collection(db, 'teamMessages'), handleNewTeamMessage);
      attachAddedListener('orderMessages', collection(db, 'orderMessages'), handleNewOrderMessage);
    }

    return () => {
      for (const unsub of unsubs) {
        unsub();
      }
    };
  }, [enabled, role, currentUid, pushLiveNotification]);

  return {
    liveItems,
    liveToasts,
    dismissToast,
    soundEnabled,
    toggleSound,
    testSound,
  };
}
