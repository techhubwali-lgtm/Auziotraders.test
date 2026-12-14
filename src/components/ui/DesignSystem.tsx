import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, ChevronLeft, ChevronRight, AlertTriangle } from 'lucide-react';

export type StatusTone = 'green' | 'amber' | 'red' | 'blue' | 'neutral';

const TONE_CLASSES: Record<StatusTone, string> = {
  green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  amber: 'bg-amber-50 text-amber-700 border-amber-200',
  red: 'bg-rose-50 text-rose-700 border-rose-200',
  blue: 'bg-sky-50 text-sky-700 border-sky-200',
  neutral: 'bg-slate-50 text-slate-600 border-slate-200',
};

const TONE_DOT_CLASSES: Record<StatusTone, string> = {
  green: 'bg-emerald-500',
  amber: 'bg-amber-500',
  red: 'bg-rose-500',
  blue: 'bg-sky-500',
  neutral: 'bg-slate-400',
};

/** Maps common domain statuses to the unified semantic palette */
export function getSemanticStatusTone(rawStatus?: string | null): StatusTone {
  const s = (rawStatus || '').toLowerCase().trim();
  if (
    /approved|paid|delivered|available|completed|active|verified|won|settled|online|cleared|released/.test(
      s
    )
  ) {
    return 'green';
  }
  if (/pending|draft|awaiting|review|in_progress|processing|booked|reserved|queued|submitted/.test(s)) {
    return 'amber';
  }
  if (/overdue|rejected|error|cancelled|suspended|failed|declined|critical|lost|blocked/.test(s)) {
    return 'red';
  }
  if (/new|info|shipped|in_transit|sailing|en_route|open|quoted|contacted/.test(s)) {
    return 'blue';
  }
  return 'neutral';
}

export const StatusBadge: React.FC<{
  tone?: StatusTone;
  label?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  hideDot?: boolean;
}> = ({ tone = 'neutral', label, children, className = '', hideDot = false }) => (
  <span
    className={`inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium leading-none whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
  >
    {!hideDot && <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${TONE_DOT_CLASSES[tone]}`} aria-hidden="true" />}
    {children ?? label}
  </span>
);

export const SectionHeader: React.FC<{
  eyebrow: string;
  title: string;
  description?: string;
  dark?: boolean;
  action?: React.ReactNode;
  className?: string;
}> = ({ eyebrow, title, description, dark = false, action, className = '' }) => (
  <div className={`flex flex-col md:flex-row md:items-end justify-between gap-4 mb-12 ${className}`}>
    <div className="max-w-2xl">
      <div className="auzio-eyebrow">{eyebrow}</div>
      <h2
        className={`auzio-h2 mt-2 ${dark ? 'text-white' : 'text-[#111827]'}`}
      >
        {title}
      </h2>
      {description && (
        <p
          className={`mt-2 text-[16px] leading-relaxed ${
            dark ? 'text-[#CBD5E1]' : 'text-[#6B7280]'
          }`}
        >
          {description}
        </p>
      )}
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);

export const RevealOnScroll: React.FC<{
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
}> = ({ children, className = '', delayMs = 0 }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    if (
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setVisible(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -24px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={delayMs > 0 ? { transitionDelay: visible ? `${delayMs}ms` : '0ms' } : undefined}
      className={`auzio-reveal ${visible ? 'auzio-reveal-visible' : ''} ${className}`}
    >
      {children}
    </div>
  );
};

export const SmoothCountUp: React.FC<{
  value: number;
  durationMs?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}> = ({ value, durationMs = 1100, prefix = '', suffix = '', className = '' }) => {
  const spanRef = useRef<HTMLSpanElement>(null);
  const [inView, setInView] = useState(false);
  const [displayValue, setDisplayValue] = useState(0);
  const previousValueRef = useRef(0);

  useEffect(() => {
    const el = spanRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          obs.disconnect();
        }
      },
      { threshold: 0.1 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    const target = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
    if (!inView) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced || target === previousValueRef.current) {
      previousValueRef.current = target;
      setDisplayValue(target);
      return;
    }

    const startVal = previousValueRef.current;
    const delta = target - startVal;
    const startTime = performance.now();
    let frameId = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const nextVal = Math.round(startVal + delta * eased);
      setDisplayValue(nextVal);
      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        previousValueRef.current = target;
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frameId);
    };
  }, [value, inView, durationMs]);

  return (
    <span ref={spanRef} className={`tabular-nums ${className}`}>
      {prefix}
      {displayValue.toLocaleString('en-US')}
      {suffix}
    </span>
  );
};

export const KpiCard: React.FC<{
  label: string;
  value: React.ReactNode;
  trend?: string;
  trendTone?: 'positive' | 'negative' | 'neutral';
  icon?: React.ReactNode;
  className?: string;
}> = ({ label, value, trend, trendTone = 'neutral', icon, className = '' }) => (
  <div className={`bg-white border border-slate-200 rounded-xl shadow-xs p-4 sm:p-5 ${className}`}>
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          {label}
        </div>
        <div
          className={`mt-1.5 text-[24px] font-bold tracking-tight leading-tight tabular-nums ${
            trendTone === 'positive'
              ? 'text-emerald-700'
              : trendTone === 'negative'
                ? 'text-rose-600'
                : 'text-slate-900'
          }`}
        >
          {value}
        </div>
        {trend && <div className="mt-1 text-[12px] text-slate-500">{trend}</div>}
      </div>
      {icon && (
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-50 border border-slate-200 text-slate-500">
          {icon}
        </div>
      )}
    </div>
  </div>
);

export interface KpiStatItem {
  label: string;
  value: React.ReactNode;
  subtext?: React.ReactNode;
  tone?: 'default' | 'positive' | 'negative' | 'warning';
  onClick?: () => void;
  actionHint?: React.ReactNode;
}

export const KpiStatStrip: React.FC<{
  items: KpiStatItem[];
  className?: string;
}> = ({ items, className = '' }) => (
  <div
    className={`bg-white border border-slate-200 rounded-xl shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 overflow-hidden ${className}`}
  >
    {items.map((item, idx) => {
      const valueColor =
        item.tone === 'positive'
          ? 'text-emerald-700'
          : item.tone === 'negative'
            ? 'text-rose-600'
            : item.tone === 'warning'
              ? 'text-amber-600'
              : 'text-slate-900';

      if (item.onClick) {
        return (
          <button
            key={idx}
            type="button"
            onClick={item.onClick}
            className="group text-left px-5 py-4 hover:bg-slate-50/80 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-900/15"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {item.label}
              </span>
              {item.actionHint}
            </div>
            <div className={`mt-1.5 text-[24px] font-bold tracking-tight leading-tight tabular-nums ${valueColor}`}>
              {item.value}
            </div>
            {item.subtext && (
              <div className="mt-1 text-[12px] text-slate-500 truncate">{item.subtext}</div>
            )}
          </button>
        );
      }

      return (
        <div key={idx} className="px-5 py-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {item.label}
            </span>
            {item.actionHint}
          </div>
          <div className={`mt-1.5 text-[24px] font-bold tracking-tight leading-tight tabular-nums ${valueColor}`}>
            {item.value}
          </div>
          {item.subtext && (
            <div className="mt-1 text-[12px] text-slate-500 truncate">{item.subtext}</div>
          )}
        </div>
      );
    })}
  </div>
);

// Shared top-most Escape key stack & body scroll lock so stacked modals behave cleanly
const modalCloseStack: Array<() => void> = [];
let globalModalKeyListenerAttached = false;
let savedBodyOverflow: string | null = null;

function handleGlobalModalKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && modalCloseStack.length > 0) {
    const topClose = modalCloseStack[modalCloseStack.length - 1];
    e.stopPropagation();
    topClose();
  }
}

export function useModalEscapeAndLock(open: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open || typeof window === 'undefined' || typeof document === 'undefined') return;

    const handler = () => onCloseRef.current();
    modalCloseStack.push(handler);

    if (modalCloseStack.length === 1) {
      savedBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }

    if (!globalModalKeyListenerAttached) {
      window.addEventListener('keydown', handleGlobalModalKeydown);
      globalModalKeyListenerAttached = true;
    }

    return () => {
      const idx = modalCloseStack.lastIndexOf(handler);
      if (idx !== -1) {
        modalCloseStack.splice(idx, 1);
      }
      if (modalCloseStack.length === 0) {
        document.body.style.overflow = savedBodyOverflow ?? '';
        savedBodyOverflow = null;
        if (globalModalKeyListenerAttached) {
          window.removeEventListener('keydown', handleGlobalModalKeydown);
          globalModalKeyListenerAttached = false;
        }
      }
    };
  }, [open]);
}

export interface CenteredModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  widthClass?: string;
  zIndexClass?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export const CenteredModal: React.FC<CenteredModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'max-w-2xl',
  zIndexClass = 'z-50',
  footer,
  children,
}) => {
  useModalEscapeAndLock(open, onClose);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`auzio-modal-in relative w-full ${widthClass} max-h-[90vh] flex flex-col rounded-xl bg-white shadow-xl border border-slate-200 overflow-hidden`}
      >
        {/* Sticky Header */}
        <div className="shrink-0 flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold tracking-tight text-slate-900 leading-snug truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 text-[13px] text-slate-500 leading-relaxed">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:bg-slate-50 hover:text-slate-700 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5">{children}</div>

        {/* Sticky Action Footer */}
        {footer && (
          <div className="shrink-0 border-t border-slate-200 bg-slate-50/80 px-6 py-3.5 flex items-center justify-end gap-2.5">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

// Backwards-compatible export so all existing modal call sites render as centered viewport modals
export const SlideDrawer = CenteredModal;

export const EmptyState: React.FC<{
  icon?: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ icon, title, description, actionLabel, onAction }) => (
  <div className="auzio-card flex flex-col items-center justify-center px-6 py-12 text-center">
    {icon && (
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#F3F4F6] text-[#6B7280]">
        {icon}
      </div>
    )}
    <h3 className="text-[18px] font-semibold text-[#111827]">{title}</h3>
    <p className="mt-1 max-w-md text-[14px] text-[#6B7280]">{description}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="auzio-btn-primary auzio-btn-admin mt-6"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

export const TableSkeleton: React.FC<{ rows?: number; cols?: number }> = ({
  rows = 6,
  cols = 6,
}) => (
  <div className="overflow-hidden rounded-[12px] border border-[#E5E7EB] bg-white">
    <div className="border-b border-[#E5E7EB] bg-[#F9FAFB] px-6 py-3">
      <div className="h-4 w-48 rounded auzio-shimmer" />
    </div>
    <div className="divide-y divide-[#E5E7EB]">
      {Array.from({ length: rows }).map((_, r) => (
        <div
          key={r}
          className="grid gap-4 px-6 py-4 h-14 items-center"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: cols }).map((__, c) => (
            <div key={c} className="h-4 rounded auzio-shimmer" />
          ))}
        </div>
      ))}
    </div>
  </div>
);

export const CardSkeletonGrid: React.FC<{ count?: number }> = ({ count = 6 }) => (
  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
    {Array.from({ length: count }).map((_, idx) => (
      <div key={idx} className="auzio-card-web overflow-hidden">
        <div className="aspect-[16/10] w-full auzio-shimmer" />
        <div className="p-6 space-y-3">
          <div className="h-5 w-3/4 rounded auzio-shimmer" />
          <div className="h-4 w-1/2 rounded auzio-shimmer" />
          <div className="pt-2 flex items-center justify-between gap-3">
            <div className="h-6 w-28 rounded auzio-shimmer" />
            <div className="h-10 w-24 rounded-[10px] auzio-shimmer" />
          </div>
        </div>
      </div>
    ))}
  </div>
);

export const PaginationBar: React.FC<{
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (next: number) => void;
}> = ({ page, pageSize, totalItems, onPageChange }) => {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const start = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(totalItems, page * pageSize);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E7EB] bg-white px-6 py-3 text-[13px] text-[#6B7280]">
      <span className="tabular-nums">
        Showing <strong className="font-semibold text-[#111827]">{start}–{end}</strong> of{' '}
        <strong className="font-semibold text-[#111827]">{totalItems}</strong>
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="inline-flex h-9 items-center gap-1 rounded-[10px] border border-[#E5E7EB] bg-white px-3 text-[13px] font-semibold text-[#111827] hover:bg-[#F7F8FA] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          <ChevronLeft className="h-4 w-4" strokeWidth={1.75} /> Prev
        </button>
        <span className="px-2 tabular-nums text-[#111827] font-semibold">
          Page {page} of {totalPages}
        </span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex h-9 items-center gap-1 rounded-[10px] border border-[#E5E7EB] bg-white px-3 text-[13px] font-semibold text-[#111827] hover:bg-[#F7F8FA] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          Next <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
};

export const ConfirmModal: React.FC<{
  open: boolean;
  title: string;
  description?: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
}> = ({
  open,
  title,
  description,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  busy = false,
  loading = false,
  onConfirm,
  onCancel,
  children,
}) => {
  const isBusy = busy || loading;
  useModalEscapeAndLock(open, () => {
    if (!isBusy) onCancel();
  });

  if (!open || typeof document === 'undefined') return null;
  const bodyText = description || message || '';
  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isBusy) {
          onCancel();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="auzio-modal-in relative w-full max-w-lg max-h-[90vh] flex flex-col rounded-xl bg-white shadow-xl border border-slate-200 overflow-hidden"
      >
        <div className="shrink-0 flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
          <div className="flex items-start gap-3 min-w-0">
            {danger && (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rose-50 border border-rose-200 text-rose-600">
                <AlertTriangle className="h-4.5 w-4.5" strokeWidth={1.75} />
              </div>
            )}
            <div className="min-w-0">
              <h3 className="text-[16px] font-semibold tracking-tight text-slate-900 leading-snug">{title}</h3>
              {bodyText && <p className="mt-1 text-[13px] text-slate-500 leading-relaxed">{bodyText}</p>}
            </div>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onCancel}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:bg-slate-50 hover:text-slate-700 transition-colors cursor-pointer disabled:opacity-50"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {children && (
          <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5">{children}</div>
        )}

        <div className="shrink-0 border-t border-slate-200 bg-slate-50/80 px-6 py-3.5 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={isBusy}
            className="auzio-btn-secondary auzio-btn-admin"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isBusy}
            className={
              danger
                ? 'auzio-btn-danger auzio-btn-admin'
                : 'auzio-btn-primary auzio-btn-admin'
            }
          >
            {isBusy ? 'Saving...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export const FieldError: React.FC<{ error?: string; message?: string }> = ({ error, message }) => {
  const text = error || message;
  return text ? <p className="mt-1 text-[13px] text-[#DC2626]">{text}</p> : null;
};
