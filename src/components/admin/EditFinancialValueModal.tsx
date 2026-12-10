import { CheckCircle2, Pencil, RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  REP_CURRENCY_SYMBOLS,
  REP_ORDER_CURRENCIES,
  convertRepMoney,
  formatRepMoney,
  getOrderNativePricing,
  normalizeRepCurrency,
  updateCustomerFinancialOverride,
  updateOrderFinancialValues,
} from '../../services/enterpriseService';
import type {
  ExportOrder,
  RepOrderCurrency,
  UserProfile,
  UserRole,
} from '../../types/portal';
import { CenteredModal } from '../ui/DesignSystem';

const CUSTOMER_OVERRIDE_KEY = '__CUSTOMER_OVERRIDE__';

const CURRENCY_LABELS: Record<RepOrderCurrency, string> = {
  GBP: 'GBP (£)',
  JPY: 'JPY (¥)',
  USD: 'USD ($)',
  EUR: 'EUR (€)',
  PKR: 'PKR (Rs)',
};

export interface EditFinancialValueModalProps {
  open: boolean;
  onClose: () => void;
  mode: 'order' | 'customer';
  initialOrder?: ExportOrder | null;
  customer?: UserProfile | null;
  customerOrders?: ExportOrder[];
  initialFocusField?: 'cnf' | 'paid';
  fxRates: Record<string, number>;
  actorRole: UserRole;
  actorUid: string;
  actorName: string;
  onSaved?: (message: string) => void;
}

function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function EditFinancialValueModal({
  open,
  onClose,
  mode,
  initialOrder = null,
  customer = null,
  customerOrders = [],
  initialFocusField = 'cnf',
  fxRates,
  actorRole,
  actorUid,
  actorName,
  onSaved,
}: EditFinancialValueModalProps) {
  const activeOrders = useMemo(
    () => customerOrders.filter((o) => !o.archived),
    [customerOrders]
  );

  const hasExistingOverride = Boolean(
    customer &&
      (customer.customTotalValueNative != null || customer.customTotalPaidNative != null)
  );

  const [targetId, setTargetId] = useState<string>('');
  const [currency, setCurrency] = useState<RepOrderCurrency>('GBP');
  const [cnfInput, setCnfInput] = useState<string>('');
  const [paidInput, setPaidInput] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);

  const cnfRef = useRef<HTMLInputElement | null>(null);
  const paidRef = useRef<HTMLInputElement | null>(null);

  const loadValuesForTarget = (selectedTargetId: string) => {
    setError('');
    if (selectedTargetId === CUSTOMER_OVERRIDE_KEY && customer) {
      const curr = normalizeRepCurrency(
        customer.customFinancialCurrency || customer.preferredCurrency || 'GBP'
      );
      let summedCnf = 0;
      let summedPaid = 0;
      for (const ord of activeOrders) {
        const p = getOrderNativePricing(ord, fxRates);
        summedCnf += convertRepMoney(p.cnf, p.currency, curr, fxRates);
        summedPaid += convertRepMoney(p.paid, p.currency, curr, fxRates);
      }
      const initialCnf =
        customer.customTotalValueNative != null
          ? round2(Number(customer.customTotalValueNative))
          : round2(summedCnf);
      const initialPaid =
        customer.customTotalPaidNative != null
          ? round2(Number(customer.customTotalPaidNative))
          : round2(summedPaid);
      setCurrency(curr);
      setCnfInput(String(initialCnf));
      setPaidInput(String(initialPaid));
      return;
    }

    const matchedOrder =
      (initialOrder && initialOrder.id === selectedTargetId ? initialOrder : null) ||
      activeOrders.find((o) => o.id === selectedTargetId) ||
      initialOrder;

    if (matchedOrder) {
      const pricing = getOrderNativePricing(matchedOrder, fxRates);
      setCurrency(pricing.currency);
      setCnfInput(String(pricing.cnf));
      setPaidInput(String(pricing.paid));
    } else {
      setCurrency(normalizeRepCurrency(customer?.preferredCurrency || 'GBP'));
      setCnfInput('0');
      setPaidInput('0');
    }
  };

  useEffect(() => {
    if (!open) return;
    setNote('');
    setError('');

    let nextTarget = '';
    if (mode === 'order' && initialOrder) {
      nextTarget = initialOrder.id;
    } else if (mode === 'customer') {
      if (hasExistingOverride || activeOrders.length === 0) {
        nextTarget = CUSTOMER_OVERRIDE_KEY;
      } else {
        nextTarget = activeOrders[0].id;
      }
    } else if (initialOrder) {
      nextTarget = initialOrder.id;
    }

    setTargetId(nextTarget);
    loadValuesForTarget(nextTarget);

    // Focus the clicked financial input cleanly after render
    const timer = window.setTimeout(() => {
      if (initialFocusField === 'paid') {
        paidRef.current?.focus();
        paidRef.current?.select();
      } else {
        cnfRef.current?.focus();
        cnfRef.current?.select();
      }
    }, 40);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, initialOrder?.id, customer?.uid]);

  const parsedCnf = useMemo(() => {
    const n = Number(cnfInput);
    return Number.isFinite(n) && n >= 0 ? round2(n) : 0;
  }, [cnfInput]);

  const parsedPaid = useMemo(() => {
    const n = Number(paidInput);
    return Number.isFinite(n) && n >= 0 ? round2(n) : 0;
  }, [paidInput]);

  const previewBalance = Math.max(0, round2(parsedCnf - parsedPaid));
  const previewPct =
    parsedCnf > 0
      ? Math.min(100, Math.round((parsedPaid / parsedCnf) * 100))
      : parsedPaid > 0
        ? 100
        : 0;
  const isFullyPaid = parsedCnf > 0 ? previewBalance <= 0 : previewBalance <= 0 && parsedPaid > 0;

  const selectedOrderObj = useMemo(() => {
    if (targetId === CUSTOMER_OVERRIDE_KEY) return null;
    if (initialOrder && initialOrder.id === targetId) return initialOrder;
    return activeOrders.find((o) => o.id === targetId) || null;
  }, [targetId, initialOrder, activeOrders]);

  const showTargetSelector =
    mode === 'customer' &&
    Boolean(customer) &&
    (activeOrders.length >= 2 || (activeOrders.length === 1 && hasExistingOverride));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawCnf = Number(cnfInput);
    const rawPaid = Number(paidInput);

    if (cnfInput.trim() === '' || !Number.isFinite(rawCnf) || rawCnf < 0) {
      setError('Please enter a valid Total Value / C&F Price (0 or higher).');
      return;
    }
    if (paidInput.trim() === '' || !Number.isFinite(rawPaid) || rawPaid < 0) {
      setError('Please enter a valid Total Paid amount (0 or higher).');
      return;
    }

    setError('');
    setSaving(true);
    try {
      if (targetId === CUSTOMER_OVERRIDE_KEY && customer) {
        await updateCustomerFinancialOverride({
          customer,
          currency,
          customTotalValueNative: rawCnf,
          customTotalPaidNative: rawPaid,
          actorRole,
          actorName,
        });
        onSaved?.(
          `Updated ${customer.displayName}'s totals to ${formatRepMoney(rawCnf, currency)} (${formatRepMoney(rawPaid, currency)} paid).`
        );
        onClose();
        return;
      }

      if (!selectedOrderObj) {
        setError('Please choose an order to update.');
        setSaving(false);
        return;
      }

      const updated = await updateOrderFinancialValues({
        order: selectedOrderObj,
        currency,
        cnfPriceNative: rawCnf,
        paidAmountNative: rawPaid,
        fxRates,
        actorRole,
        actorUid,
        actorName,
        note: note.trim() || undefined,
      });

      // If this customer previously had a custom override while editing a single order, clear override if 1 car
      if (customer && hasExistingOverride && activeOrders.length === 1) {
        await updateCustomerFinancialOverride({
          customer,
          currency,
          customTotalValueNative: null,
          customTotalPaidNative: null,
          actorRole,
          actorName,
        });
      }

      onSaved?.(
        `Updated ${selectedOrderObj.orderNumber}: C&F ${formatRepMoney(updated.cnfPriceNative, updated.currency)} · Paid ${formatRepMoney(updated.paidAmountNative, updated.currency)} · Due ${formatRepMoney(updated.balanceAmountNative, updated.currency)}.`
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save financial figures.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetOverride = async () => {
    if (!customer) return;
    setSaving(true);
    setError('');
    try {
      await updateCustomerFinancialOverride({
        customer,
        currency,
        customTotalValueNative: null,
        customTotalPaidNative: null,
        actorRole,
        actorName,
      });
      onSaved?.(`Reset ${customer.displayName}'s totals back to automatic car order sum.`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset custom override.');
    } finally {
      setSaving(false);
    }
  };

  const subtitle = selectedOrderObj
    ? `${selectedOrderObj.orderNumber} · ${selectedOrderObj.vehicleTitle} (${selectedOrderObj.customerName})`
    : customer
      ? `${customer.displayName} · Custom Customer Totals`
      : 'Update exact C&F price, paid amount, and currency';

  const currSymbol = REP_CURRENCY_SYMBOLS[currency] || '£';

  return (
    <CenteredModal
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      widthClass="max-w-lg"
      zIndexClass="z-[60]"
      title="Edit Financial Value"
      subtitle={subtitle}
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-2">
          <div>
            {targetId === CUSTOMER_OVERRIDE_KEY && hasExistingOverride && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleResetOverride()}
                className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[12.5px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset to Auto-Sum</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="h-10 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[13px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="edit-financial-value-form"
              disabled={saving}
              className="inline-flex items-center gap-1.5 h-10 px-5 rounded-lg bg-[#C8102E] hover:bg-[#A60D26] text-white text-[13px] font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{saving ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </div>
        </div>
      }
    >
      <form id="edit-financial-value-form" onSubmit={handleSave} className="space-y-4">
        {/* Target selector when customer has multiple cars */}
        {showTargetSelector && (
          <div>
            <label
              htmlFor="edit-fin-target"
              className="block text-[12px] font-semibold text-slate-700 mb-1.5"
            >
              Choose Car Order or Customer Total
            </label>
            <select
              id="edit-fin-target"
              value={targetId}
              onChange={(e) => {
                const nextId = e.target.value;
                setTargetId(nextId);
                loadValuesForTarget(nextId);
              }}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-[13px] font-medium text-slate-900 focus:outline-none focus:border-[#0B1426]"
            >
              {activeOrders.map((ord) => {
                const p = getOrderNativePricing(ord, fxRates);
                return (
                  <option key={ord.id} value={ord.id}>
                    {ord.orderNumber} — {ord.vehicleTitle} (C&amp;F {formatRepMoney(p.cnf, p.currency)})
                  </option>
                );
              })}
              <option value={CUSTOMER_OVERRIDE_KEY}>
                Customer Custom Override Total (All Cars Combined)
              </option>
            </select>
            {targetId === CUSTOMER_OVERRIDE_KEY && (
              <p className="mt-1 text-[11.5px] text-slate-500">
                Overrides the customer&apos;s top Total Value &amp; Total Paid summary cards directly.
              </p>
            )}
          </div>
        )}

        {/* Currency Selector */}
        <div>
          <label className="block text-[12px] font-semibold text-slate-700 mb-1.5">
            Currency
          </label>
          <div className="grid grid-cols-5 gap-1.5">
            {REP_ORDER_CURRENCIES.map((code) => {
              const active = currency === code;
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => setCurrency(code)}
                  className={`h-9 rounded-lg border text-[12px] font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0B1426] text-white border-[#0B1426] shadow-xs'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50 hover:border-slate-400'
                  }`}
                >
                  {CURRENCY_LABELS[code]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Exact Numeric Inputs (step="any" — zero step restrictions) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label
              htmlFor="edit-fin-cnf"
              className="block text-[12px] font-semibold text-slate-700 mb-1.5"
            >
              Total Value / C&amp;F Price ({currSymbol})
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] font-bold text-slate-500">
                {currSymbol}
              </span>
              <input
                ref={cnfRef}
                id="edit-fin-cnf"
                type="number"
                step="any"
                min="0"
                required
                value={cnfInput}
                onChange={(e) => setCnfInput(e.target.value)}
                placeholder="e.g. 8450.50"
                className="w-full h-11 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-[15px] font-bold text-slate-900 tabular-nums focus:outline-none focus:border-[#0B1426] focus:ring-2 focus:ring-[#0B1426]/10"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="edit-fin-paid"
              className="block text-[12px] font-semibold text-slate-700 mb-1.5"
            >
              Total Paid ({currSymbol})
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] font-bold text-slate-500">
                {currSymbol}
              </span>
              <input
                ref={paidRef}
                id="edit-fin-paid"
                type="number"
                step="any"
                min="0"
                required
                value={paidInput}
                onChange={(e) => setPaidInput(e.target.value)}
                placeholder="e.g. 2500"
                className="w-full h-11 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-[15px] font-bold text-[#16A34A] tabular-nums focus:outline-none focus:border-[#0B1426] focus:ring-2 focus:ring-[#0B1426]/10"
              />
            </div>
          </div>
        </div>

        {/* Optional Adjustment Note */}
        {targetId !== CUSTOMER_OVERRIDE_KEY && (
          <div>
            <label
              htmlFor="edit-fin-note"
              className="block text-[12px] font-semibold text-slate-700 mb-1"
            >
              Reason / Note (Optional)
            </label>
            <input
              id="edit-fin-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Fixed pricing typo or adjusted bank wire figure"
              className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-[13px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0B1426]"
            />
          </div>
        )}

        {/* Live Balance Due & Payment Progress Preview */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-[12.5px]">
            <span className="font-semibold text-slate-700 flex items-center gap-1.5">
              <Pencil className="w-3.5 h-3.5 text-slate-500" />
              Live Recalculated Balance
            </span>
            <span className="font-bold text-slate-900 tabular-nums">{previewPct}% paid</span>
          </div>

          <div className="h-2.5 w-full rounded-full bg-slate-200 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-200 ${
                isFullyPaid ? 'bg-[#16A34A]' : 'bg-[#C8102E]'
              }`}
              style={{ width: `${previewPct}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[13px] tabular-nums">
            <span className="text-slate-600">
              C&amp;F:{' '}
              <strong className="text-slate-900">{formatRepMoney(parsedCnf, currency)}</strong>
            </span>
            <span className="text-[#16A34A] font-semibold">
              Paid: {formatRepMoney(parsedPaid, currency)}
            </span>
            <span className={`font-bold ${isFullyPaid ? 'text-[#16A34A]' : 'text-[#C8102E]'}`}>
              {isFullyPaid
                ? 'Paid in Full'
                : `Balance Due: ${formatRepMoney(previewBalance, currency)}`}
            </span>
          </div>
        </div>

        <p className="text-[11.5px] text-slate-500 leading-relaxed">
          Saving immediately updates Balance Due, Payment Progress %, Operations &gt; Orders, Accounts, and all live KPI dashboards.
        </p>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] font-medium text-red-700">
            {error}
          </div>
        )}
      </form>
    </CenteredModal>
  );
}
