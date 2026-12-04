import {
  CheckCircle2,
  Eye,
  History,
  Landmark,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { isSuperAdminRole } from '../data/permissions';
import { uploadFileAsset } from '../lib/firebase';
import {
  permanentlyDeleteTestimonial,
  saveCmsVersionAndOptionalPublish,
} from '../services/enterpriseService';
import { ConfirmModal } from './ui/DesignSystem';
import { formatDateTime } from '../utils/formatters';
import type {
  CmsVersionRecord,
  CompanySettings,
  CustomerTestimonial,
  LandingPageContent,
  UserProfile,
  UserRole,
} from '../types/portal';

interface AdminCmsPanelProps {
  landingContent: LandingPageContent;
  companySettings?: CompanySettings;
  cmsVersions?: CmsVersionRecord[];
  testimonials: CustomerTestimonial[];
  currentUser?: UserProfile | null;
  currentRole?: UserRole;
  onSaveLandingContent: (next: LandingPageContent) => Promise<void>;
  onSaveCompanySettings?: (next: CompanySettings) => Promise<void>;
  onSaveTestimonial: (
    input: Omit<CustomerTestimonial, 'id' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onDeleteTestimonial: (id: string) => Promise<void>;
  onOpenSettings?: () => void;
  onToast?: (msg: string) => void;
}

const DEFAULT_CMS_REMITTANCE_BANK = {
  bankName: 'Sumitomo Mitsui Banking Corporation (SMBC)',
  bankBranch: 'Yokohama Corporate Branch',
  accountName: 'AUZIO TRADERS CO., LTD.',
  accountNumber: '742-0918452',
  swiftCode: 'SMBCJPJT',
  bankAddress: '1-1-2 Marunouchi, Chiyoda-ku, Tokyo 100-0005, Japan',
};

function resolveInitialRemittanceBank(
  landingContent: LandingPageContent,
  companySettings?: CompanySettings
) {
  const cms = landingContent.remittanceBank;
  return {
    bankName:
      companySettings?.bankName?.trim() ||
      cms?.bankName?.trim() ||
      DEFAULT_CMS_REMITTANCE_BANK.bankName,
    bankBranch:
      companySettings?.bankBranch?.trim() ||
      cms?.bankBranch?.trim() ||
      DEFAULT_CMS_REMITTANCE_BANK.bankBranch,
    accountName:
      companySettings?.accountName?.trim() ||
      cms?.accountName?.trim() ||
      DEFAULT_CMS_REMITTANCE_BANK.accountName,
    accountNumber:
      (companySettings?.accountNumber?.trim() &&
      companySettings.accountNumber.trim() !== '0000-0000000'
        ? companySettings.accountNumber.trim()
        : '') ||
      cms?.accountNumber?.trim() ||
      DEFAULT_CMS_REMITTANCE_BANK.accountNumber,
    swiftCode:
      companySettings?.swiftCode?.trim() ||
      cms?.swiftCode?.trim() ||
      DEFAULT_CMS_REMITTANCE_BANK.swiftCode,
    bankAddress:
      companySettings?.bankAddress?.trim() ||
      cms?.bankAddress?.trim() ||
      DEFAULT_CMS_REMITTANCE_BANK.bankAddress,
  };
}

export function AdminCmsPanel({
  landingContent,
  companySettings,
  cmsVersions = [],
  testimonials,
  currentUser = null,
  currentRole = 'marketing',
  onSaveLandingContent,
  onSaveCompanySettings,
  onSaveTestimonial,
  onDeleteTestimonial,
  onOpenSettings,
  onToast,
}: AdminCmsPanelProps) {
  const [draft, setDraft] = useState<LandingPageContent>(() => ({
    ...landingContent,
    remittanceBank: resolveInitialRemittanceBank(landingContent, companySettings),
  }));
  const [savingCms, setSavingCms] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [uploadingHero, setUploadingHero] = useState(false);
  const [cmsError, setCmsError] = useState('');

  const isSuperAdmin = isSuperAdminRole(currentRole, currentUser);

  // Testimonial composer
  const [editingRevId, setEditingRevId] = useState<string | undefined>(undefined);
  const [deletingRev, setDeletingRev] = useState<CustomerTestimonial | null>(null);
  const [revName, setRevName] = useState('');
  const [revCountry, setRevCountry] = useState('');
  const [revVehicle, setRevVehicle] = useState('');
  const [revPhotoUrl, setRevPhotoUrl] = useState('');
  const [revRating, setRevRating] = useState(5);
  const [revText, setRevText] = useState('');
  const [revApproved, setRevApproved] = useState(true);
  const [savingRev, setSavingRev] = useState(false);

  // FAQ composer
  const [newFaqQ, setNewFaqQ] = useState('');
  const [newFaqA, setNewFaqA] = useState('');

  useEffect(() => {
    setDraft({
      ...landingContent,
      remittanceBank: resolveInitialRemittanceBank(landingContent, companySettings),
    });
  }, [landingContent, companySettings]);

  const handlePublishCms = async (e: React.FormEvent) => {
    e.preventDefault();
    setCmsError('');
    setSavingCms(true);
    try {
      const bankPayload = draft.remittanceBank || resolveInitialRemittanceBank(draft, companySettings);
      const nextContent: LandingPageContent = {
        ...draft,
        remittanceBank: {
          bankName: bankPayload.bankName.trim(),
          bankBranch: bankPayload.bankBranch.trim(),
          accountName: bankPayload.accountName.trim(),
          accountNumber: bankPayload.accountNumber.trim(),
          swiftCode: bankPayload.swiftCode.trim().toUpperCase(),
          bankAddress: bankPayload.bankAddress.trim(),
        },
      };
      await saveCmsVersionAndOptionalPublish({
        content: nextContent,
        publish: true,
        summary: 'Published live website content',
        existingVersions: cmsVersions,
        actorName: currentUser?.displayName || 'Marketing',
        actorRole: currentRole,
      });
      if (isSuperAdmin && companySettings && onSaveCompanySettings && nextContent.remittanceBank) {
        await onSaveCompanySettings({
          ...companySettings,
          bankName: nextContent.remittanceBank.bankName,
          bankBranch: nextContent.remittanceBank.bankBranch,
          accountName: nextContent.remittanceBank.accountName,
          accountNumber: nextContent.remittanceBank.accountNumber,
          swiftCode: nextContent.remittanceBank.swiftCode,
          bankAddress: nextContent.remittanceBank.bankAddress,
        });
      }
      onToast?.('Website changes & remittance bank details published live.');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to publish website content. Please try again.';
      setCmsError(msg);
      onToast?.(msg);
    } finally {
      setSavingCms(false);
    }
  };

  const handleSaveDraft = async () => {
    setCmsError('');
    setSavingDraft(true);
    try {
      await saveCmsVersionAndOptionalPublish({
        content: draft,
        publish: false,
        summary: 'Saved CMS draft',
        existingVersions: cmsVersions,
        actorName: currentUser?.displayName || 'Marketing',
        actorRole: currentRole,
      });
      onToast?.('Draft saved to CMS version history without modifying live website.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save CMS draft.';
      setCmsError(msg);
      onToast?.(msg);
    } finally {
      setSavingDraft(false);
    }
  };

  const handleRestoreVersion = async (v: CmsVersionRecord) => {
    setCmsError('');
    setDraft(v.content);
    try {
      await saveCmsVersionAndOptionalPublish({
        content: v.content,
        publish: true,
        summary: `Restored v${v.versionNumber}`,
        existingVersions: cmsVersions,
        actorName: currentUser?.displayName || 'Marketing',
        actorRole: currentRole,
      });
      await onSaveLandingContent(v.content);
      onToast?.(`Restored & published version from ${formatDateTime(v.createdAt)}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to restore CMS version.';
      setCmsError(msg);
      onToast?.(msg);
    }
  };

  const handleUploadHeroImage = async (file: File | null) => {
    if (!file) return;
    setCmsError('');
    setUploadingHero(true);
    try {
      const uploaded = await uploadFileAsset('cms/hero', file);
      setDraft((prev) => ({ ...prev, heroImageUrl: uploaded.url }));
      onToast?.('Hero image uploaded — click Publish Live to update the website.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Hero image upload failed.';
      setCmsError(msg);
      onToast?.(msg);
    } finally {
      setUploadingHero(false);
    }
  };

  const handleAddTestimonial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revName.trim() || !revCountry.trim() || !revVehicle.trim() || !revText.trim()) return;
    setSavingRev(true);
    try {
      await onSaveTestimonial(
        {
          customerName: revName.trim(),
          country: revCountry.trim(),
          vehiclePurchased: revVehicle.trim(),
          photoUrl: revPhotoUrl.trim(),
          rating: revRating,
          reviewText: revText.trim(),
          verified: true,
          approved: revApproved,
        },
        editingRevId
      );
      setEditingRevId(undefined);
      setRevName('');
      setRevCountry('');
      setRevVehicle('');
      setRevPhotoUrl('');
      setRevRating(5);
      setRevText('');
    } finally {
      setSavingRev(false);
    }
  };

  const handleAddFaq = () => {
    if (!newFaqQ.trim() || !newFaqA.trim()) return;
    setDraft((prev) => ({
      ...prev,
      faqs: [
        ...prev.faqs,
        {
          id: `faq-${Date.now()}`,
          question: newFaqQ.trim(),
          answer: newFaqA.trim(),
        },
      ],
    }));
    setNewFaqQ('');
    setNewFaqA('');
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handlePublishCms} className="auzio-card p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] pb-4">
          <div>
            <h2 className="text-[24px] font-bold text-[#111827] tracking-tight">Website CMS</h2>
            <p className="text-[14px] text-[#6B7280] mt-0.5">
              Edit hero copy, promotional banner, FAQs, and verified buyer reviews with Draft / Publish / Version Restore.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPreview((p) => !p)}
              className="auzio-btn-secondary"
            >
              <Eye className="w-4 h-4" />
              {showPreview ? 'Hide Preview' : 'Preview'}
            </button>
            <button
              type="button"
              onClick={() => void handleSaveDraft()}
              disabled={savingDraft}
              className="auzio-btn-secondary"
            >
              {savingDraft ? 'Saving...' : 'Save Draft'}
            </button>
            <button type="submit" disabled={savingCms} className="auzio-btn-primary">
              <Save className="w-4 h-4" />
              {savingCms ? 'Publishing...' : 'Publish Live'}
            </button>
          </div>
        </div>

        {/* Live Hero Preview */}
        {showPreview && (
          <div className="rounded-xl overflow-hidden border border-[#E5E7EB] bg-[#0B1B33] text-white p-6 space-y-2">
            {draft.promoBannerEnabled && draft.promoBannerText && (
              <div className="inline-block px-3 py-1 rounded bg-[#C8102E] text-[12px] font-semibold">
                {draft.promoBannerText}
              </div>
            )}
            <h3 className="text-[22px] font-bold">{draft.heroHeadline}</h3>
            <p className="text-[14px] text-slate-300 max-w-2xl">{draft.heroDescription}</p>
          </div>
        )}

        {/* Single-Source Contact Banner */}
        <div className="p-4 rounded-xl bg-[#F7F8FA] border border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3 text-[13px]">
          <div className="text-[#111827]">
            <strong>Contact Details &amp; Real Statistics:</strong> Phone, email, WhatsApp, and office address come automatically from <strong>Settings → Company Profile</strong> ({companySettings?.supportEmail || 'Not set yet'}). Cars Exported and Countries Served compute automatically from completed Orders — zero manual fake counts.
          </div>
          {onOpenSettings && (
            <button type="button" onClick={onOpenSettings} className="auzio-btn-secondary h-8 px-3 text-[12px]">
              Open Settings
            </button>
          )}
        </div>

        {/* Promo Banner */}
        <div className="p-4 rounded-xl bg-[#F7F8FA] border border-[#E5E7EB] space-y-3">
          <label className="flex items-center gap-2 text-[13px] font-semibold text-[#111827] cursor-pointer">
            <input
              type="checkbox"
              checked={draft.promoBannerEnabled}
              onChange={(e) => setDraft({ ...draft, promoBannerEnabled: e.target.checked })}
              className="accent-[#C8102E]"
            />
            <span>Enable Top Announcement Banner</span>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-[12px] font-semibold text-[#6B7280] mb-1">Banner Message</label>
              <input
                type="text"
                value={draft.promoBannerText}
                onChange={(e) => setDraft({ ...draft, promoBannerText: e.target.value })}
                className="auzio-input w-full"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#6B7280] mb-1">CTA Label</label>
              <input
                type="text"
                value={draft.promoBannerCtaLabel}
                onChange={(e) => setDraft({ ...draft, promoBannerCtaLabel: e.target.value })}
                className="auzio-input w-full"
              />
            </div>
          </div>
        </div>

        {/* Hero Section */}
        <div className="space-y-3">
          <h3 className="text-[16px] font-semibold text-[#111827]">Hero Section Copy &amp; Visual</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[#6B7280] mb-1">Main Headline (H1)</label>
              <input
                type="text"
                value={draft.heroHeadline}
                onChange={(e) => setDraft({ ...draft, heroHeadline: e.target.value })}
                className="auzio-input w-full"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#6B7280] mb-1">Secondary Headline</label>
              <input
                type="text"
                value={draft.heroSecondaryHeadline}
                onChange={(e) => setDraft({ ...draft, heroSecondaryHeadline: e.target.value })}
                className="auzio-input w-full"
              />
            </div>
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[#6B7280] mb-1">Hero Description</label>
            <textarea
              rows={2}
              value={draft.heroDescription}
              onChange={(e) => setDraft({ ...draft, heroDescription: e.target.value })}
              className="auzio-input w-full"
            />
          </div>
          {cmsError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] font-medium text-red-700">
              {cmsError}
            </div>
          )}
          <div className="flex flex-wrap items-end gap-3">
            {draft.heroImageUrl && (
              <div className="h-14 w-24 shrink-0 overflow-hidden rounded-lg border border-[#E5E7EB] bg-[#0B1B33]">
                <img
                  src={draft.heroImageUrl}
                  alt="Hero banner preview"
                  className="h-full w-full object-cover"
                />
              </div>
            )}
            <div className="flex-1 min-w-[240px]">
              <label className="block text-[12px] font-semibold text-[#6B7280] mb-1">
                Hero Image URL or Upload
              </label>
              <input
                type="text"
                value={draft.heroImageUrl}
                onChange={(e) => setDraft({ ...draft, heroImageUrl: e.target.value })}
                placeholder="https://... or upload an image"
                className="auzio-input w-full"
              />
            </div>
            <label className="auzio-btn-secondary cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>{uploadingHero ? 'Uploading...' : 'Upload Hero Photo'}</span>
              <input
                type="file"
                accept="image/*"
                disabled={uploadingHero}
                onChange={(e) => {
                  const selected = e.target.files?.[0] || null;
                  e.target.value = '';
                  void handleUploadHeroImage(selected);
                }}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {/* About & SEO */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-3">
            <h3 className="text-[16px] font-semibold text-[#111827]">About Us &amp; UK Import Info</h3>
            <input
              type="text"
              value={draft.aboutHeadline}
              onChange={(e) => setDraft({ ...draft, aboutHeadline: e.target.value })}
              placeholder="About Headline"
              className="auzio-input w-full"
            />
            <textarea
              rows={2}
              value={draft.aboutIntro}
              onChange={(e) => setDraft({ ...draft, aboutIntro: e.target.value })}
              placeholder="About Introduction"
              className="auzio-input w-full"
            />
            <textarea
              rows={2}
              value={draft.aboutMission}
              onChange={(e) => setDraft({ ...draft, aboutMission: e.target.value })}
              placeholder="Mission / UK Import Process Overview"
              className="auzio-input w-full"
            />
          </div>

          <div className="space-y-3">
            <h3 className="text-[16px] font-semibold text-[#111827]">SEO Metadata &amp; Social Links</h3>
            <input
              type="text"
              value={draft.seoTitle}
              onChange={(e) => setDraft({ ...draft, seoTitle: e.target.value })}
              placeholder="SEO Meta Title"
              className="auzio-input w-full"
            />
            <textarea
              rows={2}
              value={draft.seoDescription}
              onChange={(e) => setDraft({ ...draft, seoDescription: e.target.value })}
              placeholder="SEO Meta Description"
              className="auzio-input w-full"
            />
            <div className="grid grid-cols-2 gap-2">
              {(['facebook', 'instagram', 'youtube', 'linkedin'] as const).map((net) => (
                <input
                  key={net}
                  type="url"
                  value={draft.socialLinks[net]}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      socialLinks: { ...draft.socialLinks, [net]: e.target.value },
                    })
                  }
                  placeholder={`https://${net}.com/...`}
                  className="auzio-input w-full"
                />
              ))}
            </div>
          </div>
        </div>

        {/* Official Remittance Bank (Synced with Services Page & Company Settings) */}
        <div className="space-y-3 border-t border-[#E5E7EB] pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Landmark className="w-4 h-4 text-[#C8102E]" />
              <h3 className="text-[16px] font-semibold text-[#111827]">
                Official Remittance Bank (Services Page &amp; Proforma Invoices)
              </h3>
            </div>
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="text-[12px] font-semibold text-[#C8102E] hover:underline cursor-pointer"
              >
                Open Full Banking Settings →
              </button>
            )}
          </div>
          <p className="text-[12px] text-[#6B7280]">
            Displayed on the Services page Official Remittance Bank (Bank TT Only) card and synced
            with Company Settings when published by the Super Admin.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {(
              [
                ['bankName', 'Bank Name', 'Sumitomo Mitsui Banking Corporation (SMBC)'],
                ['bankBranch', 'Branch', 'Yokohama Corporate Branch'],
                ['accountName', 'Beneficiary', 'AUZIO TRADERS CO., LTD.'],
                ['accountNumber', 'Account No.', '742-0918452'],
                ['swiftCode', 'SWIFT / BIC', 'SMBCJPJT'],
                ['bankAddress', 'Bank Address', '1-1-2 Marunouchi, Chiyoda-ku, Tokyo 100-0005, Japan'],
              ] as const
            ).map(([field, label, placeholder]) => (
              <div key={field}>
                <label className="block text-[12px] font-semibold text-[#6B7280] mb-1">
                  {label}
                </label>
                <input
                  type="text"
                  disabled={!isSuperAdmin}
                  value={draft.remittanceBank?.[field] ?? ''}
                  onChange={(e) => {
                    const current =
                      draft.remittanceBank ||
                      resolveInitialRemittanceBank(draft, companySettings);
                    setDraft({
                      ...draft,
                      remittanceBank: {
                        ...current,
                        [field]:
                          field === 'swiftCode' ? e.target.value.toUpperCase() : e.target.value,
                      },
                    });
                  }}
                  placeholder={placeholder}
                  className="auzio-input w-full disabled:bg-[#F3F4F6] disabled:text-[#6B7280]"
                />
              </div>
            ))}
          </div>
          {!isSuperAdmin && (
            <p className="text-[12px] text-[#6B7280]">
              Only the Super Admin can modify corporate Bank TT wire details.
            </p>
          )}
        </div>

        {/* FAQ Manager */}
        <div className="space-y-3 border-t border-[#E5E7EB] pt-5">
          <h3 className="text-[16px] font-semibold text-[#111827]">FAQ Manager ({draft.faqs.length})</h3>
          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {draft.faqs.map((faq, idx) => (
              <div
                key={faq.id}
                className="p-3 rounded-lg border border-[#E5E7EB] bg-[#F7F8FA] flex items-start justify-between gap-3"
              >
                <div className="flex-1 space-y-1.5">
                  <input
                    type="text"
                    value={faq.question}
                    onChange={(e) => {
                      const next = [...draft.faqs];
                      next[idx] = { ...faq, question: e.target.value };
                      setDraft({ ...draft, faqs: next });
                    }}
                    className="auzio-input w-full h-9"
                  />
                  <textarea
                    rows={2}
                    value={faq.answer}
                    onChange={(e) => {
                      const next = [...draft.faqs];
                      next[idx] = { ...faq, answer: e.target.value };
                      setDraft({ ...draft, faqs: next });
                    }}
                    className="auzio-input w-full"
                  />
                </div>
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        faqs: draft.faqs.filter((f) => f.id !== faq.id),
                      })
                    }
                    aria-label="Remove FAQ"
                    title="Delete FAQ (Super Admin)"
                    className="p-1.5 text-[#DC2626] hover:bg-red-50 rounded-md cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2">
            <input
              type="text"
              value={newFaqQ}
              onChange={(e) => setNewFaqQ(e.target.value)}
              placeholder="New FAQ question..."
              className="sm:col-span-4 auzio-input"
            />
            <input
              type="text"
              value={newFaqA}
              onChange={(e) => setNewFaqA(e.target.value)}
              placeholder="New FAQ answer..."
              className="sm:col-span-6 auzio-input"
            />
            <button type="button" onClick={handleAddFaq} className="sm:col-span-2 auzio-btn-primary">
              <Plus className="w-4 h-4" />
              Add FAQ
            </button>
          </div>
        </div>
      </form>

      {/* Version History with Restore */}
      {cmsVersions.length > 0 && (
        <div className="auzio-card p-6 space-y-4">
          <div className="flex items-center gap-2 text-[16px] font-semibold text-[#111827]">
            <History className="w-4 h-4 text-[#0B1B33]" />
            <span>CMS Version History ({cmsVersions.length})</span>
          </div>
          <div className="divide-y divide-[#E5E7EB]">
            {cmsVersions.slice(0, 10).map((ver) => (
              <div key={ver.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-[13px]">
                <div>
                  <span
                    className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold mr-2 ${
                      ver.status === 'published'
                        ? 'bg-emerald-50 text-[#16A34A]'
                        : 'bg-amber-50 text-[#D97706]'
                    }`}
                  >
                    {ver.status === 'published' ? 'Published' : 'Draft'}
                  </span>
                  <span className="font-semibold text-[#111827]">{ver.content.heroHeadline}</span>
                  <div className="text-[12px] text-[#6B7280] mt-0.5 tabular-nums">
                    Saved by {ver.savedByName} on {formatDateTime(ver.createdAt)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRestoreVersion(ver)}
                  className="auzio-btn-secondary h-8 px-3 text-[12px]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restore
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Verified Testimonials Manager */}
      <div className="auzio-card p-6 space-y-5">
        <div>
          <h3 className="text-[18px] font-semibold text-[#111827]">
            Verified Customer Reviews
          </h3>
          <p className="text-[12px] text-[#6B7280] mt-0.5">
            Only approved real customer reviews appear publicly on the website.
          </p>
        </div>

        <form onSubmit={handleAddTestimonial} className="p-4 rounded-xl bg-[#F7F8FA] border border-[#E5E7EB] space-y-3">
          <div className="text-[13px] font-semibold text-[#111827]">Add Verified Buyer Review</div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="text"
              required
              value={revName}
              onChange={(e) => setRevName(e.target.value)}
              placeholder="Customer Name *"
              className="auzio-input"
            />
            <input
              type="text"
              required
              value={revCountry}
              onChange={(e) => setRevCountry(e.target.value)}
              placeholder="Country (e.g. United Kingdom) *"
              className="auzio-input"
            />
            <input
              type="text"
              required
              value={revVehicle}
              onChange={(e) => setRevVehicle(e.target.value)}
              placeholder="Vehicle Purchased *"
              className="auzio-input"
            />
            <select
              value={revRating}
              onChange={(e) => setRevRating(Number(e.target.value))}
              className="auzio-input"
            >
              <option value={5}>5 Stars</option>
              <option value={4}>4 Stars</option>
              <option value={3}>3 Stars</option>
              <option value={2}>2 Stars</option>
              <option value={1}>1 Star</option>
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="url"
              value={revPhotoUrl}
              onChange={(e) => setRevPhotoUrl(e.target.value)}
              placeholder="Optional Delivery Photo URL"
              className="auzio-input"
            />
            <input
              type="text"
              required
              value={revText}
              onChange={(e) => setRevText(e.target.value)}
              placeholder="Verified customer review text *"
              className="sm:col-span-2 auzio-input"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-[12px] font-medium text-[#111827] cursor-pointer">
              <input
                type="checkbox"
                checked={revApproved}
                onChange={(e) => setRevApproved(e.target.checked)}
                className="accent-[#C8102E]"
              />
              <span>Publish immediately</span>
            </label>
            <button type="submit" disabled={savingRev} className="auzio-btn-primary">
              <Plus className="w-4 h-4" />
              {savingRev ? 'Saving...' : 'Save Review'}
            </button>
          </div>
        </form>

        {testimonials.length === 0 ? (
          <div className="text-[13px] text-[#6B7280] py-4 text-center">
            No verified buyer reviews stored yet.
          </div>
        ) : (
          <div className="divide-y divide-[#E5E7EB]">
            {testimonials.map((t) => (
              <div key={t.id} className="py-3 flex flex-wrap items-start justify-between gap-3 text-[13px]">
                <div className="space-y-1 max-w-2xl">
                  <div className="flex items-center gap-2 font-semibold text-[#111827]">
                    <span>{t.customerName}</span>
                    <span className="text-[#6B7280]">·</span>
                    <span className="text-[#6B7280]">{t.country}</span>
                    <span className="text-[#6B7280]">·</span>
                    <span className="text-[#C8102E]">{t.vehiclePurchased}</span>
                  </div>
                  <div className="flex items-center gap-0.5 text-[#C8102E]">
                    {Array.from({ length: t.rating }).map((_, i) => (
                      <Star key={i} className="w-3.5 h-3.5 fill-[#C8102E]" />
                    ))}
                  </div>
                  <p className="text-[#6B7280]">{t.reviewText}</p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void onSaveTestimonial(
                        {
                          customerName: t.customerName,
                          country: t.country,
                          vehiclePurchased: t.vehiclePurchased,
                          photoUrl: t.photoUrl,
                          rating: t.rating,
                          reviewText: t.reviewText,
                          verified: t.verified,
                          approved: !t.approved,
                        },
                        t.id
                      )
                    }
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[12px] font-semibold cursor-pointer ${
                      t.approved
                        ? 'bg-emerald-50 text-[#16A34A] border border-emerald-200'
                        : 'bg-[#F7F8FA] text-[#6B7280] border border-[#E5E7EB]'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{t.approved ? 'Published' : 'Hidden'}</span>
                  </button>
                  {isSuperAdmin && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingRevId(t.id);
                          setRevName(t.customerName);
                          setRevCountry(t.country);
                          setRevVehicle(t.vehiclePurchased);
                          setRevPhotoUrl(t.photoUrl || '');
                          setRevRating(t.rating);
                          setRevText(t.reviewText);
                          setRevApproved(t.approved);
                        }}
                        title="Edit review (Super Admin)"
                        aria-label="Edit review"
                        className="p-1.5 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-slate-100 cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingRev(t)}
                        title="Delete review permanently (Super Admin)"
                        aria-label="Delete review"
                        className="p-1.5 rounded-lg text-[#DC2626] hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmModal
        open={Boolean(deletingRev)}
        title="Delete Customer Review Permanently?"
        description={
          deletingRev
            ? `Permanently delete the review from ${deletingRev.customerName} (${deletingRev.vehiclePurchased})? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete Review"
        danger
        onCancel={() => setDeletingRev(null)}
        onConfirm={async () => {
          if (!deletingRev) return;
          try {
            await permanentlyDeleteTestimonial({
              id: deletingRev.id,
              authorName: deletingRev.customerName,
              actorRole: currentRole,
              actorName: currentUser?.displayName || 'Super Admin',
            });
            await onDeleteTestimonial(deletingRev.id).catch(() => undefined);
            onToast?.(`Deleted review from ${deletingRev.customerName}.`);
            setDeletingRev(null);
          } catch (err) {
            onToast?.(err instanceof Error ? err.message : 'Failed to delete review.');
          }
        }}
      />
    </div>
  );
}
