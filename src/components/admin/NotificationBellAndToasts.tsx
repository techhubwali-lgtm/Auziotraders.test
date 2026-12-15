import {
  Bell,
  FileText,
  MessageSquare,
  Package,
  Play,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { LiveNotificationKind, LiveToastItem } from '../../hooks/useRealtimeNotifications';
import type { TeamChannelId } from '../../types/portal';

export interface UnifiedNotificationEntry {
  id: string;
  kind?: LiveNotificationKind;
  category: string;
  title: string;
  detail: string;
  timestampMs?: number;
  section: string;
  targetOrderId?: string;
  targetChannel?: TeamChannelId;
  targetDmUid?: string;
  urgent?: boolean;
  isLive?: boolean;
}

function formatNotificationTimestamp(timestampMs?: number): string {
  if (!timestampMs) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(timestampMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function NotificationKindIcon({ kind }: { kind?: LiveNotificationKind }) {
  if (kind === 'order') {
    return (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FEF2F2] text-[#C8102E] border border-[#FECACA]">
        <Package className="h-3.5 w-3.5" strokeWidth={1.75} />
      </span>
    );
  }
  if (kind === 'message') {
    return (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]">
        <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.75} />
      </span>
    );
  }
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]">
      <FileText className="h-3.5 w-3.5" strokeWidth={1.75} />
    </span>
  );
}

interface NotificationBellDropdownProps {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  notifications: UnifiedNotificationEntry[];
  readIds: string[];
  onMarkAllRead: () => void;
  onSelectNotification: (item: UnifiedNotificationEntry) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onTestSound: () => void;
  compact?: boolean;
}

export function NotificationBellDropdown({
  open,
  onToggle,
  onClose,
  notifications,
  readIds,
  onMarkAllRead,
  onSelectNotification,
  soundEnabled,
  onToggleSound,
  onTestSound,
  compact = false,
}: NotificationBellDropdownProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [open, onClose]);

  const unreadCount = notifications.filter((n) => !readIds.includes(n.id)).length;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={onToggle}
        aria-label="Notifications"
        className={`relative inline-flex items-center justify-center rounded-[10px] border border-[#E5E7EB] text-[#111827] hover:bg-[#F7F8FA] cursor-pointer transition-colors ${
          compact ? 'w-8 h-8' : 'w-10 h-10'
        }`}
      >
        <Bell className={compact ? 'w-4 h-4' : 'w-5 h-5'} strokeWidth={1.75} />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-[#C8102E] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-xl z-50 overflow-hidden">
          {/* Header */}
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold uppercase tracking-[0.06em] text-slate-900">
              Notifications ({unreadCount})
            </span>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="text-[12px] font-semibold text-[#C8102E] hover:underline cursor-pointer"
              >
                Mark all as read
              </button>
            )}
          </div>

          {/* Sound Controls Bar (Sound On/Off Toggle + Test Sound) */}
          <div className="px-4 py-2 border-b border-slate-100 bg-slate-50/80 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onToggleSound}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer ${
                soundEnabled
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100/70'
                  : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-100'
              }`}
              title={soundEnabled ? 'Mute notification chime' : 'Enable notification chime'}
            >
              {soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
              ) : (
                <VolumeX className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
              )}
              <span>{soundEnabled ? 'Sound On' : 'Sound Off'}</span>
            </button>

            <button
              type="button"
              onClick={onTestSound}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11.5px] font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
              title="Play a test chime to unlock browser audio"
            >
              <Play className="w-3 h-3 shrink-0" strokeWidth={2} />
              <span>Test Sound</span>
            </button>
          </div>

          {/* Notification Feed */}
          {notifications.length === 0 ? (
            <div className="p-6 text-[13px] text-slate-500 text-center">
              No notifications yet. New orders, requests, and messages will appear here in real time.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
              {notifications.map((n) => {
                const isRead = readIds.includes(n.id);
                const timeLabel = formatNotificationTimestamp(n.timestampMs);
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => onSelectNotification(n)}
                    className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors cursor-pointer flex items-start gap-3 ${
                      isRead ? 'opacity-65 bg-white' : 'bg-[#FEF2F2]/40'
                    }`}
                  >
                    <NotificationKindIcon kind={n.kind} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10.5px] font-semibold uppercase tracking-wide text-[#C8102E] truncate">
                          {n.category}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {timeLabel && (
                            <span className="text-[10.5px] text-slate-400 tabular-nums">
                              {timeLabel}
                            </span>
                          )}
                          {!isRead && (
                            <span
                              className="h-2 w-2 rounded-full bg-[#C8102E] shrink-0"
                              aria-label="Unread"
                            />
                          )}
                        </div>
                      </div>
                      <div className="text-[13px] font-semibold text-slate-900 mt-0.5 truncate">
                        {n.title}
                      </div>
                      <div className="text-[12px] text-slate-500 mt-0.5 line-clamp-2">
                        {n.detail}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface LiveNotificationToastStackProps {
  toasts: LiveToastItem[];
  onDismiss: (toastId: string) => void;
  onSelect: (toast: LiveToastItem) => void;
}

export function LiveNotificationToastStack({
  toasts,
  onDismiss,
  onSelect,
}: LiveNotificationToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="no-print fixed bottom-5 right-5 z-[95] flex flex-col gap-2.5 w-[calc(100vw-2.5rem)] max-w-sm pointer-events-none"
    >
      {toasts.map((toast) => (
        <div
          key={toast.toastId}
          className="pointer-events-auto auzio-toast-in bg-white border border-slate-200 shadow-lg rounded-xl p-3.5 flex items-start gap-3 transition-all"
        >
          <button
            type="button"
            onClick={() => onSelect(toast)}
            className="flex items-start gap-3 min-w-0 flex-1 text-left cursor-pointer"
          >
            <NotificationKindIcon kind={toast.kind} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-semibold uppercase tracking-wide text-[#C8102E]">
                  {toast.category}
                </span>
                <span className="text-[10.5px] text-slate-400 tabular-nums shrink-0">
                  Just now
                </span>
              </div>
              <div className="text-[13px] font-semibold text-slate-900 mt-0.5 truncate">
                {toast.title}
              </div>
              <div className="text-[12px] text-slate-500 mt-0.5 line-clamp-2">
                {toast.detail}
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => onDismiss(toast.toastId)}
            aria-label="Dismiss notification"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" strokeWidth={2} />
          </button>
        </div>
      ))}
    </div>
  );
}
