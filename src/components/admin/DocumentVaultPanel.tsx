import {
  Archive,
  Download,
  Eye,
  FileText,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Unlock,
  Upload,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { uploadFileAsset } from '../../lib/firebase';
import { deleteExportDocument } from '../../services/firestoreService';
import {
  BALANCE_LOCKED_DOC_TYPES,
  createVaultDocument,
  PERMANENTLY_INTERNAL_DOC_TYPES,
  releaseDocumentWithLockCheck,
  replaceDocumentVersion,
} from '../../services/enterpriseService';
import { isManagerPlusRole } from '../../data/permissions';
import {
  ConfirmModal,
  EmptyState,
  PaginationBar,
  SlideDrawer,
  StatusBadge,
} from '../ui/DesignSystem';
import { formatDate } from '../../utils/formatters';
import type {
  ExportDocType,
  ExportDocument,
  ExportOrder,
  FinanceRecord,
  UserProfile,
  UserRole,
} from '../../types/portal';

interface DocumentVaultPanelProps {
  documents: ExportDocument[];
  orders: ExportOrder[];
  financeRecords: FinanceRecord[];
  currentUser: UserProfile | null;
  currentRole: UserRole;
  canUpload: boolean;
  onToast: (msg: string) => void;
}

const DOC_CATEGORIES: Array<{ value: ExportDocType; label: string; internalLocked?: boolean }> = [
  { value: 'proforma_invoice', label: 'Proforma Invoice' },
  { value: 'commercial_invoice', label: 'Commercial Invoice' },
  { value: 'export_certificate', label: 'Export Certificate (Balance-Locked)' },
  { value: 'english_translation', label: 'English Translation' },
  { value: 'bill_of_lading', label: 'Bill of Lading (Balance-Locked)' },
  { value: 'auction_sheet', label: 'Auction Sheet' },
  { value: 'inspection_report', label: 'Inspection Report' },
  { value: 'shipping_instruction', label: 'Shipping Instruction' },
  { value: 'payment_receipt', label: 'Payment Receipt' },
  { value: 'auction_purchase_invoice', label: 'Auction Purchase Invoice (Internal Only)', internalLocked: true },
  { value: 'internal_cost_sheet', label: 'Internal Cost Sheet (Internal Only)', internalLocked: true },
];

const PAGE_SIZE = 25;

export function DocumentVaultPanel({
  documents,
  orders,
  financeRecords,
  currentUser,
  currentRole,
  canUpload,
  onToast,
}: DocumentVaultPanelProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [page, setPage] = useState(1);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [orderId, setOrderId] = useState('');
  const [docType, setDocType] = useState<ExportDocType>('export_certificate');
  const [title, setTitle] = useState('');
  const [chassisCode, setChassisCode] = useState('');
  const [notes, setNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  // Manager override modal for balance-locked release
  const [overrideTarget, setOverrideTarget] = useState<{
    doc: ExportDocument;
    balanceUsd: number;
  } | null>(null);
  const [overrideReason, setOverrideReason] = useState('');

  // Detail drawer for version history & customer access audit
  const [selectedDoc, setSelectedDoc] = useState<ExportDocument | null>(null);
  const [bulkUploading, setBulkUploading] = useState(false);

  const canManagerOverride = isManagerPlusRole(currentRole);

  const balanceByOrderId = useMemo(() => {
    const paidMap: Record<string, number> = {};
    for (const f of financeRecords) {
      if (f.type === 'payment' && f.reconciled && f.status !== 'reversed' && f.orderId) {
        paidMap[f.orderId] = (paidMap[f.orderId] || 0) + (Number(f.amountUsd) || 0);
      }
    }
    const balMap: Record<string, number> = {};
    for (const o of orders) {
      const paid = paidMap[o.id] ?? o.paidUsd ?? 0;
      balMap[o.id] = Math.max(0, (o.totalCifUsd || 0) - paid);
    }
    return balMap;
  }, [orders, financeRecords]);

  const activeDocs = useMemo(() => {
    const visible = documents.filter((d) => !d.archived);
    if (currentRole === 'sales' && currentUser) {
      const myOrderIds = new Set(
        orders.filter((o) => o.assignedRepUid === currentUser.uid).map((o) => o.id)
      );
      return visible.filter(
        (d) => myOrderIds.has(d.orderId) && !PERMANENTLY_INTERNAL_DOC_TYPES.includes(d.docType)
      );
    }
    return visible;
  }, [documents, orders, currentRole, currentUser]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeDocs.filter((d) => {
      if (categoryFilter !== 'ALL' && d.docType !== categoryFilter) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.orderNumber.toLowerCase().includes(q) ||
        (d.chassisCode || '').toLowerCase().includes(q) ||
        d.fileName.toLowerCase().includes(q)
      );
    });
  }, [activeDocs, search, categoryFilter]);

  const paged = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page]
  );

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ord = orders.find((o) => o.id === orderId);
    if (!ord || !selectedFile) {
      onToast('Select an order and attach a file.');
      return;
    }
    setUploading(true);
    try {
      const uploaded = await uploadFileAsset(`documents/${ord.orderNumber}`, selectedFile);
      await createVaultDocument({
        orderId: ord.id,
        orderNumber: ord.orderNumber,
        customerId: ord.customerId,
        chassisCode: chassisCode || ord.vehicleStockCode,
        containerId: ord.containerId || '',
        title: title.trim() || `${DOC_CATEGORIES.find((c) => c.value === docType)?.label} — ${ord.orderNumber}`,
        docType,
        fileName: uploaded.fileName,
        fileUrl: uploaded.url,
        uploadedByName: currentUser?.displayName || currentUser?.email || 'Staff',
        notes,
        actorRole: currentRole,
      });
      onToast('Uploaded document (default: Internal Only — toggle release when ready)');
      setUploadOpen(false);
      setTitle('');
      setNotes('');
      setSelectedFile(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleBulkUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBulkUploading(true);
    let matched = 0;
    try {
      for (const file of Array.from(files).slice(0, 20)) {
        const lowerName = file.name.toLowerCase();
        const ord = orders.find(
          (o) =>
            lowerName.includes(o.orderNumber.toLowerCase()) ||
            lowerName.includes(o.vehicleStockCode.toLowerCase())
        );
        if (!ord) continue;
        const guessedType: ExportDocType = lowerName.includes('bl')
          ? 'bill_of_lading'
          : lowerName.includes('export')
            ? 'export_certificate'
            : lowerName.includes('inv')
              ? 'commercial_invoice'
              : lowerName.includes('auc')
                ? 'auction_sheet'
                : 'inspection_report';
        const uploaded = await uploadFileAsset(`documents/${ord.orderNumber}`, file);
        await createVaultDocument({
          orderId: ord.id,
          orderNumber: ord.orderNumber,
          customerId: ord.customerId,
          chassisCode: ord.vehicleStockCode,
          containerId: ord.containerId || '',
          title: file.name.replace(/\.[^.]+$/, ''),
          docType: guessedType,
          fileName: uploaded.fileName,
          fileUrl: uploaded.url,
          uploadedByName: currentUser?.displayName || 'Staff',
          notes: 'Auto-matched via bulk upload filename',
          actorRole: currentRole,
        });
        matched++;
      }
      onToast(
        matched > 0
          ? `Bulk uploaded ${matched} document(s) matched to orders (all default Internal Only)`
          : 'No filenames matched existing Order # or Stock Codes (include AUZ-ORD-... or AUZ-JP-... in filename).'
      );
    } finally {
      setBulkUploading(false);
    }
  };

  const handleToggleRelease = async (docItem: ExportDocument) => {
    const nextVisible = !docItem.isCustomerVisible;
    const balanceUsd = balanceByOrderId[docItem.orderId] ?? 0;

    if (
      nextVisible &&
      BALANCE_LOCKED_DOC_TYPES.includes(docItem.docType) &&
      balanceUsd > 0
    ) {
      if (!canManagerOverride) {
        onToast(
          `Blocked: $${balanceUsd.toLocaleString()} balance due on ${docItem.orderNumber}. Only a Manager or Owner can override release.`
        );
        return;
      }
      setOverrideReason('');
      setOverrideTarget({ doc: docItem, balanceUsd });
      return;
    }

    const res = await releaseDocumentWithLockCheck({
      docRecord: docItem,
      nextVisible,
      balanceDueUsd: balanceUsd,
      actorRole: currentRole,
      actorName: currentUser?.displayName || 'Staff',
    });
    if (!res.ok) {
      onToast(res.error || 'Release blocked');
      return;
    }
    onToast(nextVisible ? `Released "${docItem.title}" to Customer Portal` : `Set "${docItem.title}" to Internal Only`);
  };

  const handleReplaceFile = async (docItem: ExportDocument, file: File | null) => {
    if (!file) return;
    const uploaded = await uploadFileAsset(`documents/${docItem.orderNumber}`, file);
    await replaceDocumentVersion({
      docRecord: docItem,
      newFileName: uploaded.fileName,
      newFileUrl: uploaded.url,
      actorRole: currentRole,
      actorName: currentUser?.displayName || 'Staff',
    });
    onToast(`Uploaded v${(docItem.version || 1) + 1} for "${docItem.title}"`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold text-[#111827]">Documents Vault</h1>
          <p className="text-[14px] text-[#6B7280]">
            Private export document storage. All uploads default to Internal Only, and B/L & Export Certificates lock automatically while balance is due.
          </p>
        </div>
        {canUpload && (
          <div className="flex items-center gap-2">
            <label className="auzio-btn-secondary cursor-pointer">
              <Upload className="h-4 w-4" /> {bulkUploading ? 'Matching...' : 'Bulk Upload (Auto-Match)'}
              <input
                type="file"
                multiple
                accept=".pdf,image/*"
                onChange={(e) => void handleBulkUpload(e.target.files)}
                className="hidden"
              />
            </label>
            <button type="button" onClick={() => setUploadOpen(true)} className="auzio-btn-primary">
              <Plus className="h-4 w-4" /> Upload Document
            </button>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="auzio-card p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search document title, order #, chassis, file name..."
            className="auzio-input pl-9"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setPage(1);
          }}
          className="auzio-input w-auto min-w-[220px]"
        >
          <option value="ALL">All 11 Categories ({activeDocs.length})</option>
          {DOC_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title="No documents in vault"
          description="Upload export certificates, Bills of Lading, invoices, or drop multiple PDFs named with order/chassis codes."
          actionLabel={canUpload ? 'Upload First Document' : undefined}
          onAction={canUpload ? () => setUploadOpen(true) : undefined}
        />
      ) : (
        <div className="auzio-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-[#F7F8FA] border-b border-[#E5E7EB]">
                <tr className="text-[12px] font-semibold text-[#6B7280]">
                  <th className="px-4 py-3">Document</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Order / Chassis</th>
                  <th className="px-4 py-3">Version</th>
                  <th className="px-4 py-3">Customer Release</th>
                  <th className="px-4 py-3">Uploaded</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] text-[14px]">
                {paged.map((d) => {
                  const permanentlyLocked = PERMANENTLY_INTERNAL_DOC_TYPES.includes(d.docType);
                  const balanceUsd = balanceByOrderId[d.orderId] ?? 0;
                  const balanceBlocked =
                    BALANCE_LOCKED_DOC_TYPES.includes(d.docType) && balanceUsd > 0;
                  return (
                    <tr
                      key={d.id}
                      onClick={() => setSelectedDoc(d)}
                      className="cursor-pointer hover:bg-[#F7F8FA]"
                    >
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-[#111827]">{d.title}</div>
                        <div className="text-[12px] text-[#6B7280]">{d.fileName}</div>
                      </td>
                      <td className="px-4 py-3.5 text-[13px] text-[#6B7280]">
                        {DOC_CATEGORIES.find((c) => c.value === d.docType)?.label || d.docType}
                      </td>
                      <td className="px-4 py-3.5 tabular-nums">
                        <div className="font-medium text-[#0B1B33]">{d.orderNumber}</div>
                        {d.chassisCode && <div className="text-[12px] text-[#6B7280]">{d.chassisCode}</div>}
                      </td>
                      <td className="px-4 py-3.5 tabular-nums text-[#6B7280]">v{d.version || 1}</td>
                      <td className="px-4 py-3.5" onClick={(e) => e.stopPropagation()}>
                        {permanentlyLocked ? (
                          <StatusBadge tone="red">
                            <Lock className="h-3 w-3" /> Permanently Internal
                          </StatusBadge>
                        ) : (
                          <button
                            type="button"
                            disabled={!canUpload}
                            onClick={() => void handleToggleRelease(d)}
                            className="inline-flex items-center gap-1.5"
                          >
                            <StatusBadge tone={d.isCustomerVisible ? 'green' : balanceBlocked ? 'amber' : 'neutral'}>
                              {d.isCustomerVisible ? (
                                <>
                                  <Unlock className="h-3 w-3" /> Released
                                </>
                              ) : balanceBlocked ? (
                                <>
                                  <ShieldAlert className="h-3 w-3" /> Balance Locked
                                </>
                              ) : (
                                <>
                                  <Lock className="h-3 w-3" /> Internal Only
                                </>
                              )}
                            </StatusBadge>
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-[12px] text-[#6B7280] whitespace-nowrap">
                        <div>{formatDate(d.createdAt)}</div>
                        <div>by {d.uploadedByName}</div>
                      </td>
                      <td
                        className="px-4 py-3.5 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <a
                            href={d.fileUrl}
                            download={d.fileName}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#111827] hover:bg-[#F7F8FA]"
                            title="Download"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </a>
                          {canUpload && (
                            <label
                              title="Upload new version"
                              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#111827] hover:bg-[#F7F8FA]"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              <input
                                type="file"
                                accept=".pdf,image/*"
                                onChange={(e) => void handleReplaceFile(d, e.target.files?.[0] || null)}
                                className="hidden"
                              />
                            </label>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={page}
            pageSize={PAGE_SIZE}
            totalItems={filtered.length}
            onPageChange={setPage}
          />
        </div>
      )}

      {/* Upload Slide Drawer */}
      <SlideDrawer
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="Upload Export Document"
        subtitle="Files default to Internal Only until explicitly released."
        footer={
          <>
            <button type="button" onClick={() => setUploadOpen(false)} className="auzio-btn-secondary">
              Cancel
            </button>
            <button
              type="submit"
              form="vault-upload-form"
              disabled={uploading}
              className="auzio-btn-primary"
            >
              {uploading ? 'Uploading...' : 'Save to Vault'}
            </button>
          </>
        }
      >
        <form id="vault-upload-form" onSubmit={handleUploadSubmit} className="space-y-4">
          <div>
            <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Linked Order *</label>
            <select
              value={orderId}
              onChange={(e) => {
                setOrderId(e.target.value);
                const ord = orders.find((o) => o.id === e.target.value);
                if (ord) setChassisCode(ord.vehicleStockCode);
              }}
              className="auzio-input"
              required
            >
              <option value="">Select order...</option>
              {orders
                .filter((o) => !o.archived)
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.orderNumber} — {o.vehicleTitle} ({o.customerCompany || o.customerName})
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Category *</label>
            <select
              value={docType}
              onChange={(e) => setDocType(e.target.value as ExportDocType)}
              className="auzio-input"
            >
              {DOC_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Document Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Original Bill of Lading"
              className="auzio-input"
            />
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Chassis / Stock Code</label>
            <input
              type="text"
              value={chassisCode}
              onChange={(e) => setChassisCode(e.target.value.toUpperCase())}
              className="auzio-input"
            />
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Attach File (PDF / Image) *</label>
            <input
              type="file"
              accept=".pdf,image/*"
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              className="block w-full text-[13px] text-[#6B7280] file:mr-3 file:rounded-lg file:border file:border-[#E5E7EB] file:bg-[#F7F8FA] file:px-3 file:py-2 file:text-[13px] file:font-semibold file:text-[#111827]"
              required
            />
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-[#E5E7EB] p-3 text-[14px]"
            />
          </div>
        </form>
      </SlideDrawer>

      {/* Document Detail Drawer (Version History & View Logs) */}
      <SlideDrawer
        open={Boolean(selectedDoc)}
        onClose={() => setSelectedDoc(null)}
        title={selectedDoc?.title || 'Document Details'}
        subtitle={selectedDoc ? `${selectedDoc.orderNumber} · v${selectedDoc.version || 1}` : ''}
        footer={
          selectedDoc && canUpload ? (
            <button
              type="button"
              onClick={async () => {
                await deleteExportDocument(selectedDoc.id);
                onToast(`Archived "${selectedDoc.title}"`);
                setSelectedDoc(null);
              }}
              className="auzio-btn-danger"
            >
              <Archive className="h-4 w-4" /> Archive Document
            </button>
          ) : undefined
        }
      >
        {selectedDoc && (
          <div className="space-y-5">
            <div className="rounded-xl border border-[#E5E7EB] p-4 space-y-2 text-[13px]">
              <div><span className="text-[#6B7280]">File:</span> <strong>{selectedDoc.fileName}</strong></div>
              <div><span className="text-[#6B7280]">Uploaded by:</span> {selectedDoc.uploadedByName}</div>
              {selectedDoc.overrideReason && (
                <div className="rounded-lg bg-[#D97706]/10 p-2.5 text-[#D97706]">
                  <strong>Manager Override ({selectedDoc.overrideByName}):</strong> {selectedDoc.overrideReason}
                </div>
              )}
            </div>

            {selectedDoc.previousVersions && selectedDoc.previousVersions.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-[14px] font-semibold text-[#111827]">Previous Versions</h4>
                {selectedDoc.previousVersions.map((pv) => (
                  <div key={pv.version} className="flex items-center justify-between rounded-lg border border-[#E5E7EB] px-3 py-2 text-[12px]">
                    <span>v{pv.version} — {pv.fileName}</span>
                    <span className="text-[#6B7280]">{formatDate(pv.replacedAt)}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2">
              <h4 className="flex items-center gap-1.5 text-[14px] font-semibold text-[#111827]">
                <Eye className="h-4 w-4" /> Customer View & Download Log
              </h4>
              {!selectedDoc.viewLogs || selectedDoc.viewLogs.length === 0 ? (
                <p className="text-[12px] text-[#6B7280]">Not viewed or downloaded by the customer yet.</p>
              ) : (
                selectedDoc.viewLogs.slice().reverse().map((vl, idx) => (
                  <div key={idx} className="flex items-center justify-between rounded-lg border border-[#E5E7EB] px-3 py-2 text-[12px]">
                    <span>
                      <strong>{vl.viewerName}</strong> ({vl.action})
                    </span>
                    <span className="text-[#6B7280]">{formatDate(vl.timestamp)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </SlideDrawer>

      {/* Manager Override Modal for Balance-Locked Documents */}
      <ConfirmModal
        open={Boolean(overrideTarget)}
        title="Balance Due — Manager Release Override"
        description={
          overrideTarget
            ? `Order ${overrideTarget.doc.orderNumber} still has $${overrideTarget.balanceUsd.toLocaleString()} balance due. Enter an audited override reason to release "${overrideTarget.doc.title}" to the customer.`
            : ''
        }
        confirmLabel="Override & Release"
        danger={true}
        onCancel={() => setOverrideTarget(null)}
        onConfirm={async () => {
          if (!overrideTarget || !overrideReason.trim()) {
            onToast('A written reason is required for Manager Override.');
            return;
          }
          const res = await releaseDocumentWithLockCheck({
            docRecord: overrideTarget.doc,
            nextVisible: true,
            balanceDueUsd: overrideTarget.balanceUsd,
            overrideReason,
            actorRole: currentRole,
            actorName: currentUser?.displayName || 'Manager',
          });
          if (res.ok) {
            onToast(`Released "${overrideTarget.doc.title}" with logged Manager Override`);
            setOverrideTarget(null);
          } else {
            onToast(res.error || 'Override failed');
          }
        }}
      >
        <textarea
          rows={3}
          value={overrideReason}
          onChange={(e) => setOverrideReason(e.target.value)}
          placeholder="Explain why this B/L or Export Certificate is released prior to full balance settlement..."
          className="w-full rounded-lg border border-[#E5E7EB] p-3 text-[14px]"
        />
      </ConfirmModal>
    </div>
  );
}
