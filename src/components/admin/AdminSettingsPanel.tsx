import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Database,
  Download,
  Globe,
  Landmark,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Unlock,
  Upload,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { WORLD_CURRENCIES } from '../../data/currencies';
import { canEditBankingDetails, canRunBackups, isOwnerRole } from '../../data/permissions';
import { uploadFileAsset } from '../../lib/firebase';
import {
  cleanupTestRecordsOwnerOnly,
  saveBankingSettingsOwnerOnly,
  saveExtendedCompanyProfile,
} from '../../services/enterpriseService';
import { formatDateTime, isValidEmail, isValidIntlPhone } from '../../utils/formatters';
import { ConfirmModal, FieldError } from '../ui/DesignSystem';
import type {
  AuditLogEntry,
  BankingSettingsDoc,
  CompanySettings,
  LiveExchangeRateState,
  UserProfile,
  UserRole,
} from '../../types/portal';

interface AdminSettingsPanelProps {
  role: UserRole;
  currentUser?: UserProfile | null;
  settings: CompanySettings;
  bankingSettings?: BankingSettingsDoc | null;
  liveFx: LiveExchangeRateState;
  auditLogs: AuditLogEntry[];
  canEditSettings: boolean;
  canViewBanking: boolean;
  canEditBanking: boolean;
  canExport: boolean;
  onRefreshFx: () => void;
  onSaveCompanyProfile: (next: CompanySettings) => Promise<void>;
  onSaveBankingDetails: (next: CompanySettings, verificationReason: string) => Promise<void>;
  onDownloadFullBackup: () => void;
  onToast?: (msg: string) => void;
}

const HIGHLIGHT_CURRENCIES = ['GBP', 'JPY', 'USD', 'PKR', 'KES', 'EUR', 'AUD', 'AED', 'CAD', 'ZAR'];

export function AdminSettingsPanel({
  role,
  currentUser = null,
  settings,
  bankingSettings = null,
  liveFx,
  auditLogs,
  canEditSettings,
  canViewBanking,
  onRefreshFx,
  onSaveCompanyProfile,
  onDownloadFullBackup,
  onToast,
}: AdminSettingsPanelProps) {
  const isOwner = isOwnerRole(role);
  const allowBankingEdit = canEditBankingDetails(role);
  const allowBackup = canRunBackups(role);

  const [subTab, setSubTab] = useState<'company' | 'exchange' | 'banking' | 'audit'>('company');

  // Single-source Company Profile draft
  const [companyDraft, setCompanyDraft] = useState({
    companyName: settings.companyName || 'Auzio Traders',
    legalName: settings.legalName || settings.companyName || 'Auzio Traders',
    companyRegNumber: settings.companyRegNumber || '',
    vatNumber: settings.vatNumber || '',
    licenseNumber: settings.licenseNumber || '',
    tagline: settings.tagline || '',
    officeAddress: settings.officeAddress || '',
    supportEmail: settings.supportEmail || '',
    companyPhone: settings.companyPhone || '',
    whatsappPhone: settings.whatsappPhone || '',
    invoicePrefix: settings.invoicePrefix || 'AUZ-INV',
    invoiceValidityDays: settings.invoiceValidityDays || 7,
    timezone: settings.timezone || 'Asia/Tokyo',
    expenseApprovalThresholdUsd: settings.expenseApprovalThresholdUsd ?? 1000,
    aiDailyLimitPerUser: settings.aiDailyLimitPerUser ?? 25,
    showThirdPartyBadges: Boolean(settings.showThirdPartyBadges),
    logoUrl: settings.logoUrl || '',
    stampUrl: settings.stampUrl || '',
    signatureUrl: settings.signatureUrl || '',
  });
  const [companyErrors, setCompanyErrors] = useState<Record<string, string>>({});
  const [savingCompany, setSavingCompany] = useState(false);
  const [uploadingField, setUploadingField] = useState<string | null>(null);

  // Owner-only Banking Details draft
  const [bankingUnlocked, setBankingUnlocked] = useState(false);
  const [bankingDraft, setBankingDraft] = useState({
    bankName: bankingSettings?.bankName || settings.bankName || '',
    bankBranch: bankingSettings?.bankBranch || settings.bankBranch || '',
    accountName: bankingSettings?.accountName || settings.accountName || '',
    accountNumber: bankingSettings?.accountNumber || settings.accountNumber || '',
    iban: bankingSettings?.iban || '',
    sortCode: bankingSettings?.sortCode || '',
    swiftCode: bankingSettings?.swiftCode || settings.swiftCode || '',
    bankAddress: bankingSettings?.bankAddress || settings.bankAddress || '',
    beneficiaryCurrency: bankingSettings?.beneficiaryCurrency || 'GBP',
  });
  const [reauthPassword, setReauthPassword] = useState('');
  const [verificationReason, setVerificationReason] = useState('');
  const [bankingError, setBankingError] = useState('');
  const [savingBanking, setSavingBanking] = useState(false);

  // Audit Log search
  const [auditSearch, setAuditSearch] = useState('');

  // Owner Test Data Cleanup modal
  const [cleanupModalOpen, setCleanupModalOpen] = useState(false);
  const [cleaningUp, setCleaningUp] = useState(false);

  useEffect(() => {
    setCompanyDraft({
      companyName: settings.companyName || 'Auzio Traders',
      legalName: settings.legalName || settings.companyName || 'Auzio Traders',
      companyRegNumber: settings.companyRegNumber || '',
      vatNumber: settings.vatNumber || '',
      licenseNumber: settings.licenseNumber || '',
      tagline: settings.tagline || '',
      officeAddress: settings.officeAddress || '',
      supportEmail: settings.supportEmail || '',
      companyPhone: settings.companyPhone || '',
      whatsappPhone: settings.whatsappPhone || '',
      invoicePrefix: settings.invoicePrefix || 'AUZ-INV',
      invoiceValidityDays: settings.invoiceValidityDays || 7,
      timezone: settings.timezone || 'Asia/Tokyo',
      expenseApprovalThresholdUsd: settings.expenseApprovalThresholdUsd ?? 1000,
      aiDailyLimitPerUser: settings.aiDailyLimitPerUser ?? 25,
      showThirdPartyBadges: Boolean(settings.showThirdPartyBadges),
      logoUrl: settings.logoUrl || '',
      stampUrl: settings.stampUrl || '',
      signatureUrl: settings.signatureUrl || '',
    });
  }, [settings]);

  useEffect(() => {
    setBankingDraft({
      bankName: bankingSettings?.bankName || settings.bankName || '',
      bankBranch: bankingSettings?.bankBranch || settings.bankBranch || '',
      accountName: bankingSettings?.accountName || settings.accountName || '',
      accountNumber: bankingSettings?.accountNumber || settings.accountNumber || '',
      iban: bankingSettings?.iban || '',
      sortCode: bankingSettings?.sortCode || '',
      swiftCode: bankingSettings?.swiftCode || settings.swiftCode || '',
      bankAddress: bankingSettings?.bankAddress || settings.bankAddress || '',
      beneficiaryCurrency: bankingSettings?.beneficiaryCurrency || 'GBP',
    });
  }, [bankingSettings, settings]);

  const bankingAuditLogs = useMemo(
    () => auditLogs.filter((l) => l.action === 'banking_details_updated'),
    [auditLogs]
  );

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.summary.toLowerCase().includes(q) ||
        l.actorEmail.toLowerCase().includes(q) ||
        (l.actorName || '').toLowerCase().includes(q) ||
        l.targetType.toLowerCase().includes(q)
    );
  }, [auditLogs, auditSearch]);

  const [companySaveError, setCompanySaveError] = useState('');

  const handleUploadBrandAsset = async (
    field: 'logoUrl' | 'stampUrl' | 'signatureUrl',
    file: File | null
  ) => {
    if (!file) return;
    setCompanySaveError('');
    setUploadingField(field);
    try {
      const uploaded = await uploadFileAsset(`company/${field}`, file);
      setCompanyDraft((prev) => ({ ...prev, [field]: uploaded.url }));
      onToast?.('Asset uploaded — click Save Company Profile to apply it.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Asset upload failed.';
      setCompanySaveError(msg);
      onToast?.(msg);
    } finally {
      setUploadingField(null);
    }
  };

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditSettings) return;
    setCompanySaveError('');
    const errs: Record<string, string> = {};
    if (!companyDraft.companyName.trim()) errs.companyName = 'Company name is required.';
    if (companyDraft.supportEmail.trim() && !isValidEmail(companyDraft.supportEmail)) {
      errs.supportEmail = 'Enter a valid email address.';
    }
    if (companyDraft.companyPhone.trim() && !isValidIntlPhone(companyDraft.companyPhone)) {
      errs.companyPhone = 'Use international format with country code (e.g. +44... or +81...).';
    }
    if (companyDraft.whatsappPhone.trim() && !isValidIntlPhone(companyDraft.whatsappPhone)) {
      errs.whatsappPhone = 'Use international format with country code (e.g. +44... or +81...).';
    }
    setCompanyErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSavingCompany(true);
    try {
      const merged: CompanySettings = {
        ...settings,
        ...companyDraft,
        registrationNumber: companyDraft.companyRegNumber,
        companyRegistrationNumber: companyDraft.companyRegNumber,
        supportPhone: companyDraft.companyPhone,
        phone: companyDraft.companyPhone,
        whatsappNumber: companyDraft.whatsappPhone,
        approvalThresholdUsd: companyDraft.expenseApprovalThresholdUsd,
      };
      await saveExtendedCompanyProfile(
        merged,
        settings,
        role,
        currentUser?.displayName || 'Admin'
      );
      await onSaveCompanyProfile(merged);
      onToast?.('Company profile saved across website, invoices, and customer portal.');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to save company profile. Please try again.';
      setCompanySaveError(msg);
      onToast?.(msg);
    } finally {
      setSavingCompany(false);
    }
  };

  const handleSaveBanking = async (e: React.FormEvent) => {
    e.preventDefault();
    setBankingError('');
    if (!allowBankingEdit || !bankingUnlocked) return;
    if (!bankingDraft.bankName.trim() || !bankingDraft.accountName.trim() || !bankingDraft.accountNumber.trim()) {
      setBankingError('Bank Name, Beneficiary Account Name, and Account Number are required.');
      return;
    }
    if (verificationReason.trim().length < 8) {
      setBankingError('Provide a clear reason (at least 8 characters) for the audit trail.');
      return;
    }
    setSavingBanking(true);
    try {
      await saveBankingSettingsOwnerOnly({
        banking: {
          bankName: bankingDraft.bankName.trim(),
          bankBranch: bankingDraft.bankBranch.trim(),
          accountName: bankingDraft.accountName.trim(),
          accountNumber: bankingDraft.accountNumber.trim(),
          iban: bankingDraft.iban.trim(),
          sortCode: bankingDraft.sortCode.trim(),
          swiftCode: bankingDraft.swiftCode.trim().toUpperCase(),
          bankAddress: bankingDraft.bankAddress.trim(),
          beneficiaryCurrency: bankingDraft.beneficiaryCurrency,
        },
        previous: bankingSettings,
        confirmPassword: reauthPassword || undefined,
        actorName: currentUser?.displayName || 'Owner',
        actorRole: role,
      });
      setBankingUnlocked(false);
      setReauthPassword('');
      setVerificationReason('');
      onToast?.('Banking details verified, saved, and permanently logged in Audit Trail.');
    } catch (err) {
      setBankingError(
        err instanceof Error
          ? err.message
          : 'Re-authentication failed. Please enter your password or confirm with Google.'
      );
    } finally {
      setSavingBanking(false);
    }
  };

  const handleRunTestCleanup = async () => {
    setCleaningUp(true);
    try {
      const res = await cleanupTestRecordsOwnerOnly(
        role,
        currentUser?.displayName || 'Owner'
      );
      const archivedCount =
        res.archivedUsers + res.archivedEmployees + res.archivedInquiries;
      const details = [
        res.archivedUsers ? `${res.archivedUsers} user(s)` : '',
        res.archivedEmployees ? `${res.archivedEmployees} HR record(s)` : '',
        res.archivedInquiries ? `${res.archivedInquiries} inquiry(s)` : '',
      ].filter(Boolean);
      setCleanupModalOpen(false);
      onToast?.(
        archivedCount > 0
          ? `Archived ${archivedCount} test/placeholder record(s): ${details.join(', ')}.`
          : 'Database is already clean — no test records found.'
      );
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Cleanup failed.');
    } finally {
      setCleaningUp(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="auzio-h2 text-[#111827]">Settings</h2>
        <p className="text-[14px] text-[#6B7280] mt-1">
          Single source of company profile, FX feeds, Owner-only banking details, backups, and read-only audit log.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Vertical Left Tabs */}
        <nav
          aria-label="Settings sections"
          className="lg:col-span-3 auzio-card p-2 space-y-1 lg:sticky lg:top-24"
        >
          {[
            { id: 'company', label: 'Company Profile', icon: Building2 },
            { id: 'exchange', label: 'Exchange Rates', icon: Globe },
            ...(canViewBanking ? [{ id: 'banking', label: 'Banking Details', icon: Landmark }] : []),
            { id: 'audit', label: 'Audit Log & Backups', icon: ShieldAlert },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id as typeof subTab)}
                className={`w-full h-10 flex items-center gap-2.5 px-3 rounded-lg text-[14px] transition-colors cursor-pointer border-l-[3px] ${
                  active
                    ? 'border-[#C8102E] bg-[#F7F8FA] text-[#0B1B33] font-semibold'
                    : 'border-transparent text-[#6B7280] hover:bg-[#F7F8FA] hover:text-[#111827] font-medium'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${active ? 'text-[#C8102E]' : 'text-[#6B7280]'}`}
                  strokeWidth={1.75}
                />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right Content Column */}
        <div className="lg:col-span-9 space-y-6 min-w-0">
      {/* TAB 1: SINGLE-SOURCE COMPANY PROFILE */}
      {subTab === 'company' && (
        <form onSubmit={handleSaveCompany} className="auzio-card p-6 space-y-6">
          <div className="border-b border-[#E5E7EB] pb-4">
            <h3 className="text-[18px] font-semibold text-[#111827]">
              Company Profile (Single Source of Truth)
            </h3>
            <p className="text-[12px] text-[#6B7280] mt-0.5">
              Feeds the public website header/footer, Proforma &amp; Commercial invoices, Customer Portal, and export documents. Leave optional fields blank if not applicable — never invent placeholder numbers.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Brand / Display Name *
              </label>
              <input
                type="text"
                disabled={!canEditSettings}
                value={companyDraft.companyName}
                onChange={(e) => setCompanyDraft((p) => ({ ...p, companyName: e.target.value }))}
                className="auzio-input w-full"
              />
              <FieldError message={companyErrors.companyName} />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Registered Legal Name
              </label>
              <input
                type="text"
                disabled={!canEditSettings}
                value={companyDraft.legalName}
                onChange={(e) => setCompanyDraft((p) => ({ ...p, legalName: e.target.value }))}
                className="auzio-input w-full"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Company Registration Number (Optional)
              </label>
              <input
                type="text"
                disabled={!canEditSettings}
                value={companyDraft.companyRegNumber}
                onChange={(e) =>
                  setCompanyDraft((p) => ({ ...p, companyRegNumber: e.target.value }))
                }
                placeholder="Leave blank if not issued"
                className="auzio-input w-full"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                VAT / Tax Registration Number (Optional)
              </label>
              <input
                type="text"
                disabled={!canEditSettings}
                value={companyDraft.vatNumber}
                onChange={(e) => setCompanyDraft((p) => ({ ...p, vatNumber: e.target.value }))}
                placeholder="e.g. GB..."
                className="auzio-input w-full"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Export / Dealer License Number (Optional)
              </label>
              <input
                type="text"
                disabled={!canEditSettings}
                value={companyDraft.licenseNumber}
                onChange={(e) => setCompanyDraft((p) => ({ ...p, licenseNumber: e.target.value }))}
                placeholder="Leave blank unless officially licensed"
                className="auzio-input w-full"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Official Support Email
              </label>
              <input
                type="email"
                disabled={!canEditSettings}
                value={companyDraft.supportEmail}
                onChange={(e) => setCompanyDraft((p) => ({ ...p, supportEmail: e.target.value }))}
                placeholder="sales@yourcompany.com"
                className="auzio-input w-full"
              />
              <FieldError message={companyErrors.supportEmail} />
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Company Phone (with +country code)
              </label>
              <input
                type="text"
                disabled={!canEditSettings}
                value={companyDraft.companyPhone}
                onChange={(e) => setCompanyDraft((p) => ({ ...p, companyPhone: e.target.value }))}
                placeholder="+44..."
                className="auzio-input w-full tabular-nums"
              />
              <FieldError message={companyErrors.companyPhone} />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                WhatsApp Number (with +country code)
              </label>
              <input
                type="text"
                disabled={!canEditSettings}
                value={companyDraft.whatsappPhone}
                onChange={(e) => setCompanyDraft((p) => ({ ...p, whatsappPhone: e.target.value }))}
                placeholder="+44..."
                className="auzio-input w-full tabular-nums"
              />
              <FieldError message={companyErrors.whatsappPhone} />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Registered Office Address
              </label>
              <input
                type="text"
                disabled={!canEditSettings}
                value={companyDraft.officeAddress}
                onChange={(e) => setCompanyDraft((p) => ({ ...p, officeAddress: e.target.value }))}
                placeholder="Enter your real office address"
                className="auzio-input w-full"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Tagline
              </label>
              <input
                type="text"
                disabled={!canEditSettings}
                value={companyDraft.tagline}
                onChange={(e) => setCompanyDraft((p) => ({ ...p, tagline: e.target.value }))}
                className="auzio-input w-full"
              />
            </div>
          </div>

          {/* Operational & Billing Policies */}
          <div className="border-t border-[#E5E7EB] pt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Invoice Prefix
              </label>
              <input
                type="text"
                disabled={!canEditSettings}
                value={companyDraft.invoicePrefix}
                onChange={(e) =>
                  setCompanyDraft((p) => ({ ...p, invoicePrefix: e.target.value.toUpperCase() }))
                }
                className="auzio-input w-full"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Quote Validity (Days)
              </label>
              <input
                type="number"
                min={1}
                max={30}
                disabled={!canEditSettings}
                value={companyDraft.invoiceValidityDays}
                onChange={(e) =>
                  setCompanyDraft((p) => ({ ...p, invoiceValidityDays: Number(e.target.value) || 7 }))
                }
                className="auzio-input w-full tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Owner Expense Approval (&gt; USD)
              </label>
              <input
                type="number"
                min={0}
                disabled={!canEditSettings}
                value={companyDraft.expenseApprovalThresholdUsd}
                onChange={(e) =>
                  setCompanyDraft((p) => ({
                    ...p,
                    expenseApprovalThresholdUsd: Number(e.target.value) || 0,
                  }))
                }
                className="auzio-input w-full tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                AI Daily Limit / Staff
              </label>
              <input
                type="number"
                min={1}
                max={500}
                disabled={!canEditSettings}
                value={companyDraft.aiDailyLimitPerUser}
                onChange={(e) =>
                  setCompanyDraft((p) => ({ ...p, aiDailyLimitPerUser: Number(e.target.value) || 25 }))
                }
                className="auzio-input w-full tabular-nums"
              />
            </div>
          </div>

          {/* Storefront Toggle */}
          <label className="flex items-center gap-2.5 p-3.5 rounded-lg bg-[#F7F8FA] border border-[#E5E7EB] text-[13px] text-[#111827] cursor-pointer">
            <input
              type="checkbox"
              disabled={!canEditSettings}
              checked={companyDraft.showThirdPartyBadges}
              onChange={(e) =>
                setCompanyDraft((p) => ({ ...p, showThirdPartyBadges: e.target.checked }))
              }
              className="w-4 h-4 accent-[#C8102E]"
            />
            <span>
              <strong>Show third-party dealer badges on website</strong> (Default OFF — hides external dealer source labels like Apple Auto / FLEX on public cards)
            </span>
          </label>

          {/* Logo, Stamp & Signature Uploads */}
          <div className="border-t border-[#E5E7EB] pt-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
            {(
              [
                { key: 'logoUrl', label: 'Company Logo' },
                { key: 'stampUrl', label: 'Company Stamp (Invoices)' },
                { key: 'signatureUrl', label: 'Authorized Signature' },
              ] as const
            ).map((asset) => (
              <div key={asset.key} className="p-3.5 rounded-xl bg-[#F7F8FA] border border-[#E5E7EB] space-y-2">
                <div className="text-[12px] font-semibold text-[#111827]">{asset.label}</div>
                {companyDraft[asset.key] ? (
                  <img
                    src={companyDraft[asset.key]}
                    alt={asset.label}
                    className="h-14 w-auto object-contain bg-white p-1.5 rounded border border-[#E5E7EB]"
                  />
                ) : (
                  <div className="h-14 flex items-center justify-center text-[12px] text-[#6B7280] bg-white rounded border border-dashed border-[#D1D5DB]">
                    Not uploaded
                  </div>
                )}
                {canEditSettings && (
                  <label className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#C8102E] hover:underline cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingField === asset.key ? 'Uploading...' : 'Upload Image'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploadingField === asset.key}
                      onChange={(e) => {
                        const selected = e.target.files?.[0] || null;
                        e.target.value = '';
                        void handleUploadBrandAsset(asset.key, selected);
                      }}
                      className="hidden"
                    />
                  </label>
                )}
              </div>
            ))}
          </div>

          {companySaveError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] font-medium text-red-700">
              {companySaveError}
            </div>
          )}

          {canEditSettings && (
            <button type="submit" disabled={savingCompany || Boolean(uploadingField)} className="auzio-btn-primary">
              {savingCompany ? 'Saving Company Profile...' : 'Save Company Profile'}
            </button>
          )}
        </form>
      )}

      {/* TAB 2: EXCHANGE RATES */}
      {subTab === 'exchange' && (
        <div className="space-y-5">
          <div className="auzio-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <CheckCircle2
                  className={`w-5 h-5 ${liveFx.ok ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}
                />
                <h3 className="text-[16px] font-semibold text-[#111827]">
                  Automatic Live Exchange-Rate Feed
                </h3>
              </div>
              <p className="text-[12px] text-[#6B7280]">
                Base Currency: <strong>USD</strong> · Last Synced:{' '}
                <span className="tabular-nums">
                  {liveFx.updatedAt ? formatDateTime(liveFx.updatedAt) : 'Pending'}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={onRefreshFx}
              disabled={liveFx.loading}
              className="auzio-btn-primary bg-[#0B1B33] hover:bg-[#13294B]"
            >
              <RefreshCw className={`w-4 h-4 ${liveFx.loading ? 'animate-spin' : ''}`} />
              {liveFx.loading ? 'Syncing...' : 'Sync Live Rates Now'}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3.5">
            {HIGHLIGHT_CURRENCIES.map((code) => {
              const info = WORLD_CURRENCIES.find((c) => c.code === code);
              const rate = liveFx.rates[code];
              return (
                <div key={code} className="auzio-card p-4">
                  <div className="text-[12px] font-semibold text-[#6B7280]">1 USD → {code}</div>
                  <div className="text-[20px] font-bold text-[#111827] mt-1 tabular-nums">
                    {typeof rate === 'number' && rate > 0
                      ? rate.toFixed(rate >= 100 ? 2 : 4)
                      : 'Unavailable'}
                  </div>
                  <div className="text-[12px] text-[#6B7280] mt-0.5 truncate">
                    {info?.name || code}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: OWNER-ONLY BANKING DETAILS */}
      {subTab === 'banking' && canViewBanking && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 auzio-card p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E7EB] pb-4">
              <div>
                <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#C8102E]">
                  <ShieldCheck className="w-4 h-4" />
                  Owner-Only Financial Control · Re-authentication Required
                </div>
                <h3 className="text-[18px] font-semibold text-[#111827] mt-1">
                  Corporate Wire &amp; Remittance Banking Details
                </h3>
                <p className="text-[12px] text-[#6B7280] mt-0.5">
                  Shown on Proforma Invoices and Customer Portal Payments. Only the Owner can modify these fields (Admin / sub-admin roles are read-only).
                </p>
                {bankingSettings?.updatedByEmail && (
                  <p className="text-[12px] text-[#111827] mt-1.5">
                    Last updated by <strong>{bankingSettings.updatedByEmail}</strong> on{' '}
                    <span className="tabular-nums">{formatDateTime(bankingSettings.updatedAt)}</span>
                  </p>
                )}
              </div>
              {allowBankingEdit ? (
                <button
                  type="button"
                  onClick={() => {
                    setBankingUnlocked((prev) => !prev);
                    setBankingError('');
                    setReauthPassword('');
                    setVerificationReason('');
                  }}
                  className={bankingUnlocked ? 'auzio-btn-secondary' : 'auzio-btn-primary'}
                >
                  {bankingUnlocked ? (
                    <>
                      <Lock className="w-4 h-4" />
                      Lock Fields
                    </>
                  ) : (
                    <>
                      <Unlock className="w-4 h-4" />
                      Unlock to Edit
                    </>
                  )}
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F7F8FA] border border-[#E5E7EB] text-[12px] font-semibold text-[#6B7280]">
                  <Lock className="w-3.5 h-3.5" />
                  Owner-Only Edit
                </span>
              )}
            </div>

            <form onSubmit={handleSaveBanking} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {[
                  { key: 'bankName', label: 'Bank Name *' },
                  { key: 'bankBranch', label: 'Branch Name' },
                  { key: 'accountName', label: 'Beneficiary Account Name *' },
                  { key: 'accountNumber', label: 'Account Number *' },
                  { key: 'iban', label: 'IBAN (Optional)' },
                  { key: 'sortCode', label: 'UK Sort Code (Optional)' },
                  { key: 'swiftCode', label: 'SWIFT / BIC Code' },
                  { key: 'bankAddress', label: 'Bank Address' },
                ].map((f) => (
                  <div key={f.key}>
                    <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                      {f.label}
                    </label>
                    <input
                      type="text"
                      disabled={!bankingUnlocked}
                      value={bankingDraft[f.key as keyof typeof bankingDraft]}
                      onChange={(e) =>
                        setBankingDraft((prev) => ({
                          ...prev,
                          [f.key]: f.key === 'swiftCode' ? e.target.value.toUpperCase() : e.target.value,
                        }))
                      }
                      className="auzio-input w-full disabled:bg-[#F7F8FA] disabled:text-[#6B7280]"
                    />
                  </div>
                ))}
              </div>

              {bankingUnlocked && allowBankingEdit && (
                <div className="p-4 rounded-xl bg-red-50 border border-red-200 space-y-3">
                  <div className="text-[13px] font-semibold text-[#DC2626] flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" />
                    Owner Identity Confirmation Required
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                        Password (leave blank if signed in with Google)
                      </label>
                      <input
                        type="password"
                        value={reauthPassword}
                        onChange={(e) => setReauthPassword(e.target.value)}
                        placeholder="Enter password to re-authenticate"
                        className="auzio-input w-full"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                        Reason for Change (Audit Log) *
                      </label>
                      <input
                        type="text"
                        required
                        value={verificationReason}
                        onChange={(e) => setVerificationReason(e.target.value)}
                        placeholder="e.g. Updated corporate UK GBP account"
                        className="auzio-input w-full"
                      />
                    </div>
                  </div>
                  {bankingError && <div className="text-[12px] font-semibold text-[#DC2626]">{bankingError}</div>}
                  <button type="submit" disabled={savingBanking} className="auzio-btn-primary">
                    {savingBanking ? 'Re-authenticating & Saving...' : 'Confirm & Save Banking Details'}
                  </button>
                </div>
              )}
            </form>
          </div>

          <div className="lg:col-span-4 auzio-card p-5 space-y-3">
            <h4 className="text-[16px] font-semibold text-[#111827]">Banking Change History</h4>
            {bankingAuditLogs.length === 0 ? (
              <p className="text-[12px] text-[#6B7280]">
                No banking modifications recorded yet. Every change logs actor, before/after state, and timestamp permanently.
              </p>
            ) : (
              <div className="space-y-2.5">
                {bankingAuditLogs.slice(0, 10).map((log) => (
                  <div
                    key={log.id}
                    className="p-3 rounded-lg bg-[#F7F8FA] border border-[#E5E7EB] text-[12px] space-y-1"
                  >
                    <div className="font-semibold text-[#111827]">
                      {log.actorName || log.actorEmail}
                    </div>
                    <div className="text-[#6B7280]">{log.summary}</div>
                    <div className="text-[11px] text-[#6B7280] tabular-nums">
                      {formatDateTime(log.createdAt)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: READ-ONLY AUDIT LOG, BACKUPS & OWNER TEST DATA CLEANUP */}
      {subTab === 'audit' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {allowBackup && (
              <div className="auzio-card p-5 flex flex-col justify-between gap-4">
                <div>
                  <h3 className="text-[16px] font-semibold text-[#111827] flex items-center gap-2">
                    <Database className="w-4 h-4 text-[#C8102E]" />
                    Full Database JSON Backup (Owner Only)
                  </h3>
                  <p className="text-[12px] text-[#6B7280] mt-1">
                    Download a timestamped snapshot of all business collections. Every export is logged in the Audit Trail.
                  </p>
                </div>
                <div>
                  <button type="button" onClick={onDownloadFullBackup} className="auzio-btn-primary bg-[#0B1B33] hover:bg-[#13294B]">
                    <Download className="w-4 h-4" />
                    Download Full JSON Backup
                  </button>
                </div>
              </div>
            )}

            {isOwner && (
              <div className="auzio-card p-5 flex flex-col justify-between gap-4">
                <div>
                  <h3 className="text-[16px] font-semibold text-[#111827] flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#C8102E]" />
                    Clean Up Test &amp; Placeholder Data
                  </h3>
                  <p className="text-[12px] text-[#6B7280] mt-1">
                    Safely archives any leftover test records (such as &ldquo;dsfj&rdquo;, &ldquo;Gg&rdquo;, &ldquo;Dd&rdquo;, &ldquo;custumer 33&rdquo;, &ldquo;Alitesting&rdquo;, or placeholder names) without permanently deleting history.
                  </p>
                </div>
                <div>
                  <button
                    type="button"
                    onClick={() => setCleanupModalOpen(true)}
                    className="auzio-btn-secondary"
                  >
                    Archive Test Records
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Read-Only Audit Trail Table */}
          <div className="auzio-card overflow-hidden">
            <div className="p-5 border-b border-[#E5E7EB] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-[18px] font-semibold text-[#111827]">
                  Immutable Audit Log ({auditLogs.length})
                </h3>
                <p className="text-[12px] text-[#6B7280]">
                  Read-only record of who, what, before, after, and when. Nobody can edit or clear audit logs.
                </p>
              </div>
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Filter by action, actor, summary..."
                className="auzio-input sm:w-72"
              />
            </div>

            {filteredAuditLogs.length === 0 ? (
              <p className="text-[13px] text-[#6B7280] py-8 text-center">
                No audit log entries match your filter.
              </p>
            ) : (
              <div className="overflow-x-auto max-h-[520px]">
                <table className="w-full text-left text-[12px]">
                  <thead className="bg-[#F7F8FA] text-[#6B7280] sticky top-0 border-b border-[#E5E7EB]">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">When</th>
                      <th className="px-4 py-2.5 font-semibold">Who</th>
                      <th className="px-4 py-2.5 font-semibold">What</th>
                      <th className="px-4 py-2.5 font-semibold">Target</th>
                      <th className="px-4 py-2.5 font-semibold">Before → After</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {filteredAuditLogs.slice(0, 100).map((log) => (
                      <tr key={log.id} className="hover:bg-[#F7F8FA] align-top">
                        <td className="px-4 py-2.5 whitespace-nowrap text-[#6B7280] tabular-nums">
                          {formatDateTime(log.createdAt)}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-[#111827]">
                            {log.actorName || log.actorEmail}
                          </div>
                          <div className="text-[#6B7280]">{log.actorRole}</div>
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="font-semibold text-[#C8102E] uppercase text-[11px]">
                            {log.action.replace(/_/g, ' ')}
                          </span>
                          <div className="text-[#111827] mt-0.5">{log.summary}</div>
                        </td>
                        <td className="px-4 py-2.5 text-[#6B7280] whitespace-nowrap">
                          {log.targetType}/{log.targetId}
                        </td>
                        <td className="px-4 py-2.5 max-w-xs text-[11px] text-[#6B7280]">
                          {log.before || log.after ? (
                            <div className="space-y-0.5">
                              {log.before && (
                                <div className="truncate">
                                  <strong className="text-[#111827]">Before:</strong>{' '}
                                  {JSON.stringify(log.before)}
                                </div>
                              )}
                              {log.after && (
                                <div className="truncate">
                                  <strong className="text-[#111827]">After:</strong>{' '}
                                  {JSON.stringify(log.after)}
                                </div>
                              )}
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
        </div>
      </div>

      <ConfirmModal
        open={cleanupModalOpen}
        title="Archive Test & Placeholder Records"
        message="This will scan users, HR employees, inquiries, vehicles, and orders for known test/placeholder records (dsfj, Gg, Dd, custumer 33, Alitesting, etc.) and mark them archived. All business history stays intact."
        confirmLabel="Archive Test Records"
        loading={cleaningUp}
        onCancel={() => setCleanupModalOpen(false)}
        onConfirm={() => void handleRunTestCleanup()}
      />
    </div>
  );
}
