import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, ChevronLeft, ChevronRight, AlertTriangle } from 'lucide-react';

export type StatusTone = 'green' | 'amber' | 'red' | 'blue' | 'neutral';

const TONE_CLASSES: Record<StatusTone, string> = {
  green: 'bg-[#16A34A]/10 text-[#16A34A] border-[#16A34A]/20',
  amber: 'bg-[#D97706]/10 text-[#D97706] border-[#D97706]/20',
  red: 'bg-[#DC2626]/10 text-[#DC2626] border-[#DC2626]/20',
  blue: 'bg-[#2563EB]/10 text-[#2563EB] border-[#2563EB]/20',
  neutral: 'bg-[#6B7280]/10 text-[#6B7280] border-[#E5E7EB]',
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
}> = ({ tone = 'neutral', label, children, className = '' }) => (
  <span
    className={`inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-semibold leading-none whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
  >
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
  <div className={`auzio-card auzio-card-hover p-6 ${className}`}>
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-[#6B7280]">{label}</div>
        <div
          className={`mt-2 text-[28px] font-bold leading-tight tabular-nums ${
            trendTone === 'positive'
              ? 'text-[#16A34A]'
              : trendTone === 'negative'
                ? 'text-[#DC2626]'
                : 'text-[#111827]'
          }`}
        >
          {value}
        </div>
        {trend && <div className="mt-1 text-[13px] text-[#6B7280]">{trend}</div>}
      </div>
      {icon && (
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[#F7F8FA] border border-[#E5E7EB] text-[#0B1B33]">
          {icon}
        </div>
      )}
    </div>
  </div>
);

export const SlideDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  widthClass?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}> = ({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'max-w-[480px]',
  footer,
  children,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-[70] overflow-hidden">
      <div
        className="fixed inset-0 bg-[#0F172A]/50 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`auzio-drawer-in fixed inset-y-0 right-0 z-[75] flex flex-col max-h-screen h-[100dvh] w-full ${widthClass} bg-white shadow-2xl border-l border-[#E2E8F0]`}
      >
        <div className="shrink-0 flex items-start justify-between gap-4 border-b border-[#E2E8F0] bg-white px-6 py-4">
          <div className="min-w-0">
            <h2 className="text-[18px] font-semibold text-[#0F172A] truncate">{title}</h2>
            {subtitle && (
              <p className="mt-0.5 text-[13px] text-[#64748B]">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-[#E2E8F0] text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#0F172A] cursor-pointer"
            aria-label="Close panel"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5">{children}</div>

        {footer && (
          <div className="shrink-0 flex items-center justify-end gap-3 border-t border-[#E2E8F0] bg-[#F8FAFC] px-6 py-4">
            {footer}
          </div>
        )}
      </aside>
    </div>,
    document.body
  );
};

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
  if (!open || typeof document === 'undefined') return null;
  const isBusy = busy || loading;
  const bodyText = description || message || '';
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-[#0F172A]/55 backdrop-blur-[1px] p-4">
      <div className="auzio-modal-in w-full max-w-md rounded-[16px] border border-[#E2E8F0] bg-white p-6 shadow-2xl">
        <div className="flex items-start gap-3">
          {danger && (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[#DC2626]/10 text-[#DC2626]">
              <AlertTriangle className="h-5 w-5" strokeWidth={1.75} />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h3 className="text-[18px] font-semibold text-[#0F172A]">{title}</h3>
            {bodyText && <p className="mt-1 text-[14px] text-[#64748B]">{bodyText}</p>}
          </div>
        </div>
        {children && <div className="mt-4">{children}</div>}
        <div className="mt-6 flex items-center justify-end gap-3">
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
