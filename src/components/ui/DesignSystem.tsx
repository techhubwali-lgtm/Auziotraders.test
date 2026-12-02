import React, { useEffect } from 'react';
import { X, ChevronLeft, ChevronRight, AlertTriangle } from 'lucide-react';

export type StatusTone = 'green' | 'amber' | 'red' | 'blue' | 'neutral';

const TONE_CLASSES: Record<StatusTone, string> = {
  green: 'bg-[#16A34A]/10 text-[#16A34A] border-[#16A34A]/20',
  amber: 'bg-[#D97706]/10 text-[#D97706] border-[#D97706]/20',
  red: 'bg-[#DC2626]/10 text-[#DC2626] border-[#DC2626]/20',
  blue: 'bg-[#2563EB]/10 text-[#2563EB] border-[#2563EB]/20',
  neutral: 'bg-[#6B7280]/10 text-[#6B7280] border-[#E5E7EB]',
};

export const StatusBadge: React.FC<{
  tone?: StatusTone;
  label?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}> = ({ tone = 'neutral', label, children, className = '' }) => (
  <span
    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[12px] font-medium leading-4 ${TONE_CLASSES[tone]} ${className}`}
  >
    {children ?? label}
  </span>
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
  widthClass = 'max-w-xl',
  footer,
  children,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#0B1B33]/40 backdrop-blur-[1px]">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative z-10 flex h-full w-full ${widthClass} flex-col bg-white shadow-2xl border-l border-[#E5E7EB]`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#E5E7EB] px-6 py-4">
          <div className="min-w-0">
            <h2 className="text-[18px] font-semibold text-[#111827] truncate">{title}</h2>
            {subtitle && (
              <p className="mt-0.5 text-[12px] text-[#6B7280]">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E5E7EB] text-[#6B7280] hover:bg-[#F7F8FA] hover:text-[#111827]"
            aria-label="Close panel"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>

        {footer && (
          <div className="flex items-center justify-end gap-3 border-t border-[#E5E7EB] bg-[#F7F8FA] px-6 py-4">
            {footer}
          </div>
        )}
      </aside>
    </div>
  );
};

export const EmptyState: React.FC<{
  icon?: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ icon, title, description, actionLabel, onAction }) => (
  <div className="flex flex-col items-center justify-center rounded-xl border border-[#E5E7EB] bg-white px-6 py-12 text-center">
    {icon && (
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#F7F8FA] text-[#6B7280] border border-[#E5E7EB]">
        {icon}
      </div>
    )}
    <h3 className="text-[16px] font-semibold text-[#111827]">{title}</h3>
    <p className="mt-1 max-w-md text-[14px] text-[#6B7280]">{description}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="auzio-btn-primary mt-5"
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
  <div className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white">
    <div className="border-b border-[#E5E7EB] bg-[#F7F8FA] px-6 py-3">
      <div className="h-4 w-48 animate-pulse rounded bg-[#E5E7EB]" />
    </div>
    <div className="divide-y divide-[#E5E7EB]">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="grid gap-4 px-6 py-4" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {Array.from({ length: cols }).map((__, c) => (
            <div key={c} className="h-4 animate-pulse rounded bg-[#F3F4F6]" />
          ))}
        </div>
      ))}
    </div>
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
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E7EB] bg-white px-6 py-3 text-[12px] text-[#6B7280]">
      <span className="tabular-nums">
        Showing <strong className="font-semibold text-[#111827]">{start}–{end}</strong> of{' '}
        <strong className="font-semibold text-[#111827]">{totalItems}</strong>
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-[12px] font-medium text-[#111827] hover:bg-[#F7F8FA] disabled:opacity-40"
        >
          <ChevronLeft className="h-3.5 w-3.5" /> Prev
        </button>
        <span className="px-2 tabular-nums text-[#111827] font-medium">
          Page {page} of {totalPages}
        </span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-[12px] font-medium text-[#111827] hover:bg-[#F7F8FA] disabled:opacity-40"
        >
          Next <ChevronRight className="h-3.5 w-3.5" />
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
  if (!open) return null;
  const isBusy = busy || loading;
  const bodyText = description || message || '';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1B33]/50 p-4">
      <div className="w-full max-w-md rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-2xl">
        <div className="flex items-start gap-3">
          {danger && (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#DC2626]/10 text-[#DC2626]">
              <AlertTriangle className="h-5 w-5" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h3 className="text-[16px] font-semibold text-[#111827]">{title}</h3>
            {bodyText && <p className="mt-1 text-[14px] text-[#6B7280]">{bodyText}</p>}
          </div>
        </div>
        {children && <div className="mt-4">{children}</div>}
        <div className="mt-6 flex items-center justify-end gap-3">
          <button type="button" onClick={onCancel} disabled={isBusy} className="auzio-btn-secondary">
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isBusy}
            className={danger ? 'auzio-btn-danger' : 'auzio-btn-primary'}
          >
            {isBusy ? 'Saving...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export const FieldError: React.FC<{ error?: string; message?: string }> = ({ error, message }) => {
  const text = error || message;
  return text ? <p className="mt-1 text-[12px] text-[#DC2626]">{text}</p> : null;
};
