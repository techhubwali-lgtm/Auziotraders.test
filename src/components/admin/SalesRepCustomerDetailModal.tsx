import {
  AlertTriangle,
  Anchor,
  ArrowRight,
  Building2,
  Calendar,
  Car,
  Check,
  MapPin,
  Plus,
  User,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { GLOBAL_PORTS, getPortById } from '../../data/ports';
import {
  REP_CURRENCY_SYMBOLS,
  REP_ORDER_CURRENCIES,
  REP_STATUS_ORDER,
  checkGlobalChassisExists,
  convertRepMoney,
  createSalesRepOrder,
  deriveRepStatusFromOrder,
  formatRepMoney,
  getOrderNativePricing,
  normalizeChassisKey,
  normalizeRepCurrency,
  updateSalesRepCustomerProfile,
} from '../../services/enterpriseService';
import type {
  ExportOrder,
  RepOrderCurrency,
  RepOrderStatus,
  UserProfile,
  UserRole,
} from '../../types/portal';
import { isValidEmail } from '../../utils/formatters';
import { CenteredModal, FieldError } from '../ui/DesignSystem';

export interface SalesRepCustomerDetailModalProps {
  customer: UserProfile | null;
  initialTab?: 'details' | 'cars';
  openAddCarInitially?: boolean;
  onClose: () => void;
  role: UserRole;
  repUid: string;
  repName: string;
  teamLeadUid?: string;
  fxRates: Record<string, number>;
  myOrders: ExportOrder[];
  allOrders: ExportOrder[];
  onOpenOrderInOrdersTab: (orderId: string) => void;
  onNotify: (msg: string) => void;
}

const STATUS_LABELS: Record<RepOrderStatus, { label: string; cls: string }> = {
  booked: { label: 'Booked', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  purchased: { label: 'Purchased', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  shipped: { label: 'Shipped', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  arrived: { label: 'Arrived', cls: 'bg-purple-50 text-purple-700 border-purple-200' },
  delivered: { label: 'Delivered', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
};

const LOADING_PORTS = ['Yokohama', 'Nagoya', 'Kobe', 'Osaka', 'Hakata', 'Kawasaki', 'Tokyo'];
const SUPPLIER_OPTIONS = ['AA Japan', 'Apex Traders'];

function formatShortDate(dateStr?: string): string {
  if (!dateStr) return '';
  const parsed = Date.parse(dateStr);
  if (Number.isNaN(parsed)) return dateStr;
  return new Date(parsed).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function SalesRepCustomerDetailModal({
  customer,
  initialTab = 'details',
  openAddCarInitially = false,
  onClose,
  role,
  repUid,
  repName,
  teamLeadUid,
  fxRates,
  myOrders,
  allOrders,
  onOpenOrderInOrdersTab,
  onNotify,
}: SalesRepCustomerDetailModalProps) {
  const [modalTab, setModalTab] = useState<'details' | 'cars'>(initialTab);
  const [showAddCarForm, setShowAddCarForm] = useState(openAddCarInitially);

  // ---------------------------------------------------------------------------
  // Tab 1: Edit Customer Details Form State
  // ---------------------------------------------------------------------------
  const [accountType, setAccountType] = useState<'dealer' | 'customer'>('dealer');
  const [displayName, setDisplayName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [phone, setPhone] = useState('');
  const [secondaryPhone, setSecondaryPhone] = useState('');
  const [email, setEmail] = useState('');
  const [country, setCountry] = useState('United Kingdom');
  const [city, setCity] = useState('');
  const [defaultPortId, setDefaultPortId] = useState('southampton-uk');
  const [preferredCurrency, setPreferredCurrency] = useState<RepOrderCurrency>('GBP');
  const [consigneeName, setConsigneeName] = useState('');
  const [consigneeAddress, setConsigneeAddress] = useState('');
  const [notifyParty, setNotifyParty] = useState('');
  const [dhlAddress, setDhlAddress] = useState('');
  const [vatNumber, setVatNumber] = useState('');
  const [companyRegNumber, setCompanyRegNumber] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('');
  const [preferredCars, setPreferredCars] = useState('');
  const [repNotes, setRepNotes] = useState('');
  const [detailErrors, setDetailErrors] = useState<Record<string, string>>({});
  const [savingDetails, setSavingDetails] = useState(false);

  // ---------------------------------------------------------------------------
  // Tab 2: Add Car Bought Form State
  // ---------------------------------------------------------------------------
  const [carMake, setCarMake] = useState('');
  const [carModel, setCarModel] = useState('');
  const [carYear, setCarYear] = useState(String(new Date().getFullYear() - 4));
  const [carChassis, setCarChassis] = useState('');
  const [carChassisDupMsg, setCarChassisDupMsg] = useState('');
  const [carColour, setCarColour] = useState('');
  const [carMileage, setCarMileage] = useState('');
  const [carSupplier, setCarSupplier] = useState('AA Japan');
  const [carAuctionLot, setCarAuctionLot] = useState('');
  const [carCurrency, setCarCurrency] = useState<RepOrderCurrency>('GBP');
  const [carCnfPrice, setCarCnfPrice] = useState('');
  const [carPaidNow, setCarPaidNow] = useState('');
  const [carDueDate, setCarDueDate] = useState('');
  const [carLoadingPort, setCarLoadingPort] = useState('Yokohama');
  const [carDestPortId, setCarDestPortId] = useState('southampton-uk');
  const [carCustomPort, setCarCustomPort] = useState('');
  const [carStatus, setCarStatus] = useState<RepOrderStatus>('booked');
  const [carVessel, setCarVessel] = useState('');
  const [carBlNumber, setCarBlNumber] = useState('');
  const [carEtdDate, setCarEtdDate] = useState('');
  const [carEtaDate, setCarEtaDate] = useState('');
  const [carNotes, setCarNotes] = useState('');
  const [carErrors, setCarErrors] = useState<Record<string, string>>({});
  const [savingCar, setSavingCar] = useState(false);

  const resetAddCarForm = (cust: UserProfile | null) => {
    setCarMake('');
    setCarModel('');
    setCarYear(String(new Date().getFullYear() - 4));
    setCarChassis('');
    setCarChassisDupMsg('');
    setCarColour('');
    setCarMileage('');
    setCarSupplier('AA Japan');
    setCarAuctionLot('');
    setCarCurrency(normalizeRepCurrency(cust?.preferredCurrency || 'GBP'));
    setCarCnfPrice('');
    setCarPaidNow('');
    setCarDueDate('');
    setCarLoadingPort('Yokohama');
    setCarDestPortId(cust?.defaultPortId || 'southampton-uk');
    setCarCustomPort('');
    setCarStatus('booked');
    setCarVessel('');
    setCarBlNumber('');
    setCarEtdDate('');
    setCarEtaDate('');
    setCarNotes('');
    setCarErrors({});
  };

  useEffect(() => {
    if (!customer) return;
    setModalTab(initialTab);
    setShowAddCarForm(openAddCarInitially);

    setAccountType(customer.role === 'dealer' ? 'dealer' : 'customer');
    setDisplayName(customer.displayName || '');
    setCompanyName(customer.companyName || '');
    setPhone(customer.phone || '');
    setSecondaryPhone(customer.secondaryPhone || '');
    setEmail(
      customer.email && !customer.email.endsWith('@client.auziotraders.local')
        ? customer.email
        : ''
    );
    setCountry(customer.country || 'United Kingdom');
    setCity(customer.city || '');
    setDefaultPortId(customer.defaultPortId || 'southampton-uk');
    setPreferredCurrency(normalizeRepCurrency(customer.preferredCurrency || 'GBP'));
    setConsigneeName(customer.consigneeName || '');
    setConsigneeAddress(customer.consigneeAddress || '');
    setNotifyParty(customer.notifyParty || '');
    setDhlAddress(customer.dhlAddress || '');
    setVatNumber(customer.vatNumber || '');
    setCompanyRegNumber(customer.companyRegNumber || '');
    setPaymentTerms(customer.paymentTerms || '');
    setPreferredCars(customer.preferredCars || '');
    setRepNotes(customer.repNotes || customer.kycNote || '');
    setDetailErrors({});
    resetAddCarForm(customer);
  }, [customer, initialTab, openAddCarInitially]);

  // All orders belonging to this customer (matched by customerId OR exact customerName fallback)
  const customerOrders = useMemo(() => {
    if (!customer) return [];
    const nameLower = (customer.displayName || '').trim().toLowerCase();
    const companyLower = (customer.companyName || '').trim().toLowerCase();
    return myOrders
      .filter((o) => {
        if (o.archived) return false;
        if (o.customerId && o.customerId === customer.uid) return true;
        if (!o.customerId && nameLower) {
          const on = (o.customerName || '').trim().toLowerCase();
          return on === nameLower || (companyLower && on === companyLower);
        }
        return false;
      })
      .sort((a, b) => (b.orderNumber || '').localeCompare(a.orderNumber || ''));
  }, [customer, myOrders]);

  const customerSummary = useMemo(() => {
    const curr = preferredCurrency;
    let totalCnf = 0;
    let totalPaid = 0;
    let totalBalance = 0;
    for (const o of customerOrders) {
      const p = getOrderNativePricing(o, fxRates);
      totalCnf += convertRepMoney(p.cnf, p.currency, curr, fxRates);
      totalPaid += convertRepMoney(p.paid, p.currency, curr, fxRates);
      totalBalance += convertRepMoney(p.balance, p.currency, curr, fxRates);
    }
    return {
      currency: curr,
      totalCnf: Math.round(totalCnf),
      totalPaid: Math.round(totalPaid),
      totalBalance: Math.round(totalBalance),
    };
  }, [customerOrders, preferredCurrency, fxRates]);

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer) return;
    const errs: Record<string, string> = {};
    if (displayName.trim().length < 2) errs.displayName = 'Please enter the customer name.';
    if (phone.trim().length < 6) errs.phone = 'Please enter a WhatsApp or phone number.';
    if (email.trim() && !isValidEmail(email)) {
      errs.email = 'Please enter a valid email address or leave blank.';
    }
    setDetailErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSavingDetails(true);
    try {
      await updateSalesRepCustomerProfile({
        customer,
        updates: {
          displayName,
          companyName,
          accountType,
          phone,
          secondaryPhone,
          email,
          country,
          city,
          defaultPortId,
          preferredCurrency,
          paymentTerms,
          preferredCars,
          consigneeName,
          consigneeAddress,
          notifyParty,
          dhlAddress,
          vatNumber,
          companyRegNumber,
          repNotes,
        },
        actorRole: role,
        actorName: repName,
      });
      onNotify(`Saved details for "${displayName.trim()}".`);
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update customer details.');
    } finally {
      setSavingDetails(false);
    }
  };

  const handleChassisBlur = async () => {
    const clean = carChassis.trim();
    if (!clean) {
      setCarChassisDupMsg('');
      return;
    }
    const res = await checkGlobalChassisExists(clean, allOrders);
    if (res.exists) {
      setCarChassisDupMsg(
        `Duplicate blocked: Chassis "${clean.toUpperCase()}" already exists on ${res.existingOrderNumber || 'another order'}.`
      );
    } else {
      setCarChassisDupMsg('');
    }
  };

  const handleSaveCarBought = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer) return;

    const errs: Record<string, string> = {};
    if (carMake.trim().length < 2) errs.make = 'Enter the car make (e.g. Toyota).';
    if (carModel.trim().length < 1) errs.model = 'Enter the car model (e.g. Prius).';
    if (!normalizeChassisKey(carChassis)) errs.chassis = 'Enter the Chassis Number.';
    if (!(Number(carCnfPrice) > 0)) errs.cnf = 'Enter the C&F price.';
    setCarErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSavingCar(true);
    try {
      const dupCheck = await checkGlobalChassisExists(carChassis, allOrders);
      if (dupCheck.exists) {
        const msg = `Duplicate blocked: Chassis "${carChassis.trim().toUpperCase()}" already exists on ${dupCheck.existingOrderNumber || 'another order'}.`;
        setCarChassisDupMsg(msg);
        setCarErrors({ chassis: msg });
        setSavingCar(false);
        return;
      }

      const selectedPort = carDestPortId === 'CUSTOM' ? null : getPortById(carDestPortId);
      const destPortName =
        carDestPortId === 'CUSTOM'
          ? carCustomPort.trim() || 'Custom Port'
          : selectedPort?.name || 'Southampton';
      const destCountry = selectedPort?.country || customer.country || 'United Kingdom';

      const created = await createSalesRepOrder({
        existingOrders: allOrders,
        customerId: customer.uid,
        customerName: customer.displayName,
        customerCompany: customer.companyName || customer.displayName,
        buyerType: customer.role === 'dealer' ? 'dealer' : 'customer',
        orderCurrency: carCurrency,
        make: carMake,
        model: carModel,
        year: Number(carYear) || new Date().getFullYear(),
        colour: carColour,
        mileageKm: Number(carMileage) || 0,
        chassisCode: carChassis,
        supplierName: carSupplier,
        auctionAndLot: carAuctionLot,
        cnfPriceNative: Number(carCnfPrice) || 0,
        initialPaidNative: Number(carPaidNow) || 0,
        paymentDueDate: carDueDate,
        loadingPort: carLoadingPort,
        destinationPortId: selectedPort?.id || 'custom-port',
        destinationPortName: destPortName,
        destinationCountry: destCountry,
        repStatus: carStatus,
        vesselName: carVessel,
        blNumber: carBlNumber,
        etdDate: carEtdDate,
        etaDate: carEtaDate,
        repNotes: carNotes,
        fxRates,
        repUid,
        repName,
        teamLeadUid,
        actorRole: role,
      });

      onNotify(
        `Added ${carYear} ${carMake.trim()} ${carModel.trim()} (${created.orderNumber}) to ${customer.displayName} & synced with Orders.`
      );
      resetAddCarForm(customer);
      setShowAddCarForm(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save car.');
    } finally {
      setSavingCar(false);
    }
  };

  return (
    <CenteredModal
      open={Boolean(customer)}
      onClose={onClose}
      widthClass="max-w-3xl"
      title={customer ? customer.displayName : 'Customer Profile'}
      subtitle={
        customer
          ? `${customer.companyName && customer.companyName !== customer.displayName ? `${customer.companyName} · ` : ''}${customer.role === 'dealer' ? 'Dealer' : 'Retail Buyer'} · ${customer.country || 'International'}`
          : ''
      }
      footer={
        modalTab === 'details' ? (
          <>
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#334155] text-[13px] font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="rep-edit-customer-details-form"
              disabled={savingDetails}
              className="h-10 px-5 rounded-lg bg-[#0B1426] hover:bg-[#1E293B] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingDetails ? 'Saving...' : 'Save Customer Details'}
            </button>
          </>
        ) : (
          <div className="w-full flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#334155] text-[13px] font-semibold cursor-pointer"
            >
              Close
            </button>
            {showAddCarForm && (
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowAddCarForm(false)}
                  className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#334155] text-[13px] font-semibold cursor-pointer"
                >
                  Cancel Car
                </button>
                <button
                  type="submit"
                  form="rep-customer-add-car-form"
                  disabled={savingCar || Boolean(carChassisDupMsg)}
                  className="h-10 px-5 rounded-lg bg-[#C8102E] hover:bg-[#A60D26] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  {savingCar ? 'Saving Car...' : 'Save Car Bought'}
                </button>
              </div>
            )}
          </div>
        )
      }
    >
      {customer && (
        <div className="space-y-5">
          {/* 2-Tab Switcher Inside Modal */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#F1F5F9] border border-[#E2E8F0]">
            <button
              type="button"
              onClick={() => setModalTab('details')}
              className={`h-10 rounded-lg inline-flex items-center justify-center gap-2 text-[13px] font-semibold transition-all cursor-pointer ${
                modalTab === 'details'
                  ? 'bg-[#0B1426] text-white shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A] hover:bg-white/70'
              }`}
            >
              <User className="w-4 h-4" />
              <span>Customer Details</span>
            </button>

            <button
              type="button"
              onClick={() => setModalTab('cars')}
              className={`h-10 rounded-lg inline-flex items-center justify-center gap-2 text-[13px] font-semibold transition-all cursor-pointer ${
                modalTab === 'cars'
                  ? 'bg-[#0B1426] text-white shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A] hover:bg-white/70'
              }`}
            >
              <Car className="w-4 h-4" />
              <span>Cars Bought</span>
              <span
                className={`px-1.5 py-0.5 rounded text-[11px] font-bold tabular-nums ${
                  modalTab === 'cars' ? 'bg-white/20 text-white' : 'bg-white text-[#334155]'
                }`}
              >
                {customerOrders.length}
              </span>
            </button>
          </div>

          {/* ================================================================= */}
          {/* TAB 1: EDIT CUSTOMER DETAILS                                      */}
          {/* ================================================================= */}
          {modalTab === 'details' && (
            <form
              id="rep-edit-customer-details-form"
              onSubmit={handleSaveDetails}
              className="space-y-5"
            >
              {/* Section 1: Basic Contact & Account */}
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3.5">
                <div className="flex items-center gap-2 text-[13px] font-bold text-[#0B1426]">
                  <User className="w-4 h-4 text-[#C8102E]" />
                  <span>Contact &amp; Account</span>
                </div>

                <div>
                  <span className="block text-[12px] font-semibold text-[#334155] mb-1">
                    Buyer Type
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'dealer', label: 'Dealer' },
                        { id: 'customer', label: 'Retail Buyer' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setAccountType(opt.id)}
                        className={`h-9 rounded-lg text-[13px] font-semibold border cursor-pointer transition-colors ${
                          accountType === opt.id
                            ? 'bg-[#0B1426] text-white border-[#0B1426]'
                            : 'bg-[#F8FAFC] text-[#334155] border-[#CBD5E1] hover:border-[#0B1426]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                    />
                    <FieldError message={detailErrors.displayName} />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                      Company / Yard Name
                    </label>
                    <input
                      type="text"
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="e.g. Clarke Imports Ltd"
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                      WhatsApp Number *
                    </label>
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+44 7700 900123"
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                    />
                    <FieldError message={detailErrors.phone} />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                      Second / Office Phone
                    </label>
                    <input
                      type="text"
                      value={secondaryPhone}
                      onChange={(e) => setSecondaryPhone(e.target.value)}
                      placeholder="Optional"
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                      Preferred Currency
                    </label>
                    <select
                      value={preferredCurrency}
                      onChange={(e) => setPreferredCurrency(e.target.value as RepOrderCurrency)}
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13.5px] font-semibold"
                    >
                      {REP_ORDER_CURRENCIES.map((c) => (
                        <option key={c} value={c}>
                          {c} ({REP_CURRENCY_SYMBOLS[c].trim()})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="buyer@example.com"
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                  />
                  <FieldError message={detailErrors.email} />
                </div>
              </div>

              {/* Section 2: Shipping, Consignee & DHL Address */}
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3.5">
                <div className="flex items-center gap-2 text-[13px] font-bold text-[#0B1426]">
                  <MapPin className="w-4 h-4 text-[#C8102E]" />
                  <span>Shipping, Consignee &amp; Document Delivery</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                      Country
                    </label>
                    <input
                      type="text"
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                      City / Area
                    </label>
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="e.g. Birmingham"
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                      Default Port
                    </label>
                    <select
                      value={defaultPortId}
                      onChange={(e) => {
                        setDefaultPortId(e.target.value);
                        const p = getPortById(e.target.value);
                        if (p.country) setCountry(p.country);
                      }}
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13.5px]"
                    >
                      {GLOBAL_PORTS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}, {p.country}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                      Consignee Name (for B/L)
                    </label>
                    <input
                      type="text"
                      value={consigneeName}
                      onChange={(e) => setConsigneeName(e.target.value)}
                      placeholder="Full name or company on Bill of Lading"
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                      Notify Party / Clearing Agent
                    </label>
                    <input
                      type="text"
                      value={notifyParty}
                      onChange={(e) => setNotifyParty(e.target.value)}
                      placeholder="Same as consignee or UK clearing agent"
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                      Consignee Address
                    </label>
                    <textarea
                      rows={2}
                      value={consigneeAddress}
                      onChange={(e) => setConsigneeAddress(e.target.value)}
                      placeholder="Full street address, postcode, country..."
                      className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                      DHL / Courier Address (for original papers)
                    </label>
                    <textarea
                      rows={2}
                      value={dhlAddress}
                      onChange={(e) => setDhlAddress(e.target.value)}
                      placeholder="Where to post Export Certificate & original B/L..."
                      className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-[13px]"
                    />
                  </div>
                </div>
              </div>

              {/* Section 3: Business Info, Buying Preferences & Notes */}
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3.5">
                <div className="flex items-center gap-2 text-[13px] font-bold text-[#0B1426]">
                  <Building2 className="w-4 h-4 text-[#C8102E]" />
                  <span>Business Details, Buying Habits &amp; Notes</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                      VAT / Tax Number
                    </label>
                    <input
                      type="text"
                      value={vatNumber}
                      onChange={(e) => setVatNumber(e.target.value)}
                      placeholder="Optional"
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                      Company Reg / ID No
                    </label>
                    <input
                      type="text"
                      value={companyRegNumber}
                      onChange={(e) => setCompanyRegNumber(e.target.value)}
                      placeholder="Optional"
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                      Payment Terms
                    </label>
                    <input
                      type="text"
                      value={paymentTerms}
                      onChange={(e) => setPaymentTerms(e.target.value)}
                      placeholder="e.g. 50% deposit, 50% before arrival"
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                    Cars They Usually Buy
                  </label>
                  <input
                    type="text"
                    value={preferredCars}
                    onChange={(e) => setPreferredCars(e.target.value)}
                    placeholder="e.g. Toyota Prius, Honda Fit, Aqua, Grade 4+, Pearl White"
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                    Notes &amp; Reminders
                  </label>
                  <textarea
                    rows={3}
                    value={repNotes}
                    onChange={(e) => setRepNotes(e.target.value)}
                    placeholder="Anything important to remember about this customer..."
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-[13px]"
                  />
                </div>
              </div>
            </form>
          )}

          {/* ================================================================= */}
          {/* TAB 2: CARS BOUGHT BY THIS CUSTOMER + ADD CAR BOUGHT FORM         */}
          {/* ================================================================= */}
          {modalTab === 'cars' && (
            <div className="space-y-4">
              {/* Customer Purchase Summary Strip */}
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="grid grid-cols-3 gap-4 flex-1">
                  <div>
                    <div className="text-[11px] font-semibold uppercase text-[#64748B]">
                      Cars bought
                    </div>
                    <div className="text-[22px] font-bold text-[#0F172A] tabular-nums">
                      {customerOrders.length}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold uppercase text-[#64748B]">
                      Total value
                    </div>
                    <div className="text-[20px] font-bold text-[#0F172A] tabular-nums">
                      {formatRepMoney(customerSummary.totalCnf, customerSummary.currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold uppercase text-[#64748B]">
                      Balance due
                    </div>
                    <div
                      className={`text-[20px] font-bold tabular-nums ${
                        customerSummary.totalBalance > 0 ? 'text-[#C8102E]' : 'text-[#16A34A]'
                      }`}
                    >
                      {customerSummary.totalBalance > 0
                        ? formatRepMoney(customerSummary.totalBalance, customerSummary.currency)
                        : 'Paid'}
                    </div>
                  </div>
                </div>

                {!showAddCarForm && (
                  <button
                    type="button"
                    onClick={() => {
                      resetAddCarForm(customer);
                      setShowAddCarForm(true);
                    }}
                    className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-[#C8102E] hover:bg-[#A60D26] text-white text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-4 h-4" strokeWidth={2.25} />
                    <span>Add Car Bought</span>
                  </button>
                )}
              </div>

              {/* Inline + Add Car Bought Form (syncs automatically with Orders tab) */}
              {showAddCarForm && (
                <form
                  id="rep-customer-add-car-form"
                  onSubmit={handleSaveCarBought}
                  className="rounded-xl border-2 border-[#0B1426]/20 bg-white p-4 space-y-4"
                >
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E2E8F0]">
                    <div>
                      <h4 className="text-[14px] font-bold text-[#0B1426]">
                        Add a Car {customer.displayName} Bought
                      </h4>
                      <p className="text-[12px] text-[#64748B]">
                        Automatically appears in your Orders tab for tracking payments, shipping and papers.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                        Make *
                      </label>
                      <input
                        type="text"
                        value={carMake}
                        onChange={(e) => setCarMake(e.target.value)}
                        placeholder="e.g. Toyota"
                        className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
                      />
                      <FieldError message={carErrors.make} />
                    </div>
                    <div>
                      <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                        Model *
                      </label>
                      <input
                        type="text"
                        value={carModel}
                        onChange={(e) => setCarModel(e.target.value)}
                        placeholder="e.g. Prius"
                        className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
                      />
                      <FieldError message={carErrors.model} />
                    </div>
                    <div>
                      <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                        Year *
                      </label>
                      <input
                        type="number"
                        min={1980}
                        max={2030}
                        value={carYear}
                        onChange={(e) => setCarYear(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                        Chassis No * (Unique)
                      </label>
                      <input
                        type="text"
                        value={carChassis}
                        onChange={(e) => {
                          setCarChassis(e.target.value.toUpperCase());
                          if (carChassisDupMsg) setCarChassisDupMsg('');
                        }}
                        onBlur={handleChassisBlur}
                        placeholder="e.g. ZVW51-6012345"
                        className={`w-full h-9 px-3 rounded-lg border font-mono text-[13px] ${
                          carChassisDupMsg ? 'border-[#C8102E] bg-red-50/40' : 'border-[#CBD5E1]'
                        }`}
                      />
                      {carChassisDupMsg ? (
                        <div className="mt-1 flex items-start gap-1.5 text-[12px] font-semibold text-[#C8102E]">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{carChassisDupMsg}</span>
                        </div>
                      ) : (
                        <FieldError message={carErrors.chassis} />
                      )}
                    </div>

                    <div>
                      <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                        Colour
                      </label>
                      <input
                        type="text"
                        value={carColour}
                        onChange={(e) => setCarColour(e.target.value)}
                        placeholder="e.g. Silver"
                        className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
                      />
                    </div>

                    <div>
                      <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                        Mileage (km)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={carMileage}
                        onChange={(e) => setCarMileage(e.target.value)}
                        placeholder="e.g. 52000"
                        className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
                      />
                    </div>

                    <div>
                      <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                        Supplier
                      </label>
                      <select
                        value={carSupplier}
                        onChange={(e) => setCarSupplier(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
                      >
                        {SUPPLIER_OPTIONS.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                        Auction &amp; Lot
                      </label>
                      <input
                        type="text"
                        value={carAuctionLot}
                        onChange={(e) => setCarAuctionLot(e.target.value)}
                        placeholder="e.g. USS Tokyo #1204"
                        className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
                      />
                    </div>
                  </div>

                  {/* Pricing & Currency */}
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-[#E2E8F0]">
                    <div>
                      <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                        Currency
                      </label>
                      <select
                        value={carCurrency}
                        onChange={(e) => setCarCurrency(e.target.value as RepOrderCurrency)}
                        className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-[13px] font-semibold"
                      >
                        {REP_ORDER_CURRENCIES.map((c) => (
                          <option key={c} value={c}>
                            {c} ({REP_CURRENCY_SYMBOLS[c].trim()})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                        C&amp;F Price ({REP_CURRENCY_SYMBOLS[carCurrency].trim()}) *
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={carCnfPrice}
                        onChange={(e) => setCarCnfPrice(e.target.value)}
                        placeholder="8500"
                        className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
                      />
                      <FieldError message={carErrors.cnf} />
                    </div>

                    <div>
                      <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                        Paid So Far
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={carPaidNow}
                        onChange={(e) => setCarPaidNow(e.target.value)}
                        placeholder="0"
                        className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
                      />
                    </div>

                    <div>
                      <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                        Payment Due
                      </label>
                      <input
                        type="date"
                        value={carDueDate}
                        onChange={(e) => setCarDueDate(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] text-[12.5px]"
                      />
                    </div>
                  </div>

                  {/* Shipping & Status */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#E2E8F0]">
                    <div>
                      <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                        Loading Port
                      </label>
                      <select
                        value={carLoadingPort}
                        onChange={(e) => setCarLoadingPort(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
                      >
                        {LOADING_PORTS.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                        Destination Port
                      </label>
                      <select
                        value={carDestPortId}
                        onChange={(e) => setCarDestPortId(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
                      >
                        {GLOBAL_PORTS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}, {p.country}
                          </option>
                        ))}
                        <option value="CUSTOM">Other port...</option>
                      </select>
                      {carDestPortId === 'CUSTOM' && (
                        <input
                          type="text"
                          value={carCustomPort}
                          onChange={(e) => setCarCustomPort(e.target.value)}
                          placeholder="Port name"
                          className="mt-1.5 w-full h-8 px-2.5 rounded-lg border border-[#CBD5E1] text-[12.5px]"
                        />
                      )}
                    </div>
                    <div>
                      <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                        Status
                      </label>
                      <select
                        value={carStatus}
                        onChange={(e) => setCarStatus(e.target.value as RepOrderStatus)}
                        className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
                      >
                        {REP_STATUS_ORDER.map((st) => (
                          <option key={st} value={st}>
                            {STATUS_LABELS[st].label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Optional Vessel & Dates */}
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                    <input
                      type="text"
                      value={carVessel}
                      onChange={(e) => setCarVessel(e.target.value)}
                      placeholder="Ship name (optional)"
                      className="h-9 px-2.5 rounded-lg border border-[#CBD5E1] text-[12.5px]"
                    />
                    <input
                      type="text"
                      value={carBlNumber}
                      onChange={(e) => setCarBlNumber(e.target.value.toUpperCase())}
                      placeholder="B/L no (optional)"
                      className="h-9 px-2.5 rounded-lg border border-[#CBD5E1] font-mono text-[12.5px]"
                    />
                    <input
                      type="date"
                      value={carEtdDate}
                      onChange={(e) => setCarEtdDate(e.target.value)}
                      aria-label="Left Japan date"
                      className="h-9 px-2.5 rounded-lg border border-[#CBD5E1] text-[12.5px]"
                    />
                    <input
                      type="date"
                      value={carEtaDate}
                      onChange={(e) => setCarEtaDate(e.target.value)}
                      aria-label="Arrival date"
                      className="h-9 px-2.5 rounded-lg border border-[#CBD5E1] text-[12.5px]"
                    />
                  </div>

                  <input
                    type="text"
                    value={carNotes}
                    onChange={(e) => setCarNotes(e.target.value)}
                    placeholder="Car or shipping notes (optional)..."
                    className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
                  />
                </form>
              )}

              {/* List of Cars Bought by This Customer */}
              {customerOrders.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-8 text-center space-y-2">
                  <Car className="w-8 h-8 text-[#94A3B8] mx-auto" />
                  <p className="text-[14px] font-semibold text-[#0F172A]">
                    No cars recorded for {customer.displayName} yet
                  </p>
                  <p className="text-[13px] text-[#64748B]">
                    Click &ldquo;+ Add Car Bought&rdquo; above to add a car with its chassis number, C&amp;F price, and shipping status.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {customerOrders.map((ord) => {
                    const st = deriveRepStatusFromOrder(ord);
                    const pricing = getOrderNativePricing(ord, fxRates);
                    const pct =
                      pricing.cnf > 0
                        ? Math.min(100, Math.round((pricing.paid / pricing.cnf) * 100))
                        : 100;
                    const paidInFull = pricing.balance <= 0;

                    return (
                      <div
                        key={ord.id}
                        className="rounded-xl border border-[#E2E8F0] bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[15px] font-bold text-[#0F172A]">
                              {ord.vehicleTitle}
                            </span>
                            <span className="font-mono text-[11.5px] font-semibold text-[#64748B]">
                              {ord.orderNumber}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded border text-[11.5px] font-semibold ${STATUS_LABELS[st].cls}`}
                            >
                              {STATUS_LABELS[st].label}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-[#475569]">
                            <span className="font-mono font-semibold text-[#0F172A]">
                              {ord.chassisCode || ord.vehicleStockCode || 'No chassis'}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Anchor className="w-3.5 h-3.5 text-[#64748B]" />
                              {ord.loadingPort || 'Yokohama'} &rarr; {ord.destinationPortName || 'TBD'}
                            </span>
                            {ord.etaDate && (
                              <span className="inline-flex items-center gap-1">
                                <Calendar className="w-3.5 h-3.5 text-[#64748B]" />
                                Arrives {formatShortDate(ord.etaDate)}
                              </span>
                            )}
                          </div>

                          <div className="pt-1 max-w-sm">
                            <div className="flex items-center justify-between text-[12px] mb-1 tabular-nums">
                              <span className="font-semibold text-[#0F172A]">
                                {formatRepMoney(pricing.paid, pricing.currency)} of{' '}
                                {formatRepMoney(pricing.cnf, pricing.currency)}
                              </span>
                              {paidInFull ? (
                                <span className="inline-flex items-center gap-1 font-semibold text-[#16A34A]">
                                  <Check className="w-3.5 h-3.5" /> Paid in full
                                </span>
                              ) : (
                                <span className="font-semibold text-[#C8102E]">
                                  {formatRepMoney(pricing.balance, pricing.currency)} left
                                </span>
                              )}
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  paidInFull ? 'bg-[#16A34A]' : 'bg-[#C8102E]'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenOrderInOrdersTab(ord.id);
                          }}
                          className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#0B1426] hover:text-white hover:border-[#0B1426] text-[#0B1426] text-[12.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <span>Payments &amp; Papers</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </CenteredModal>
  );
}
