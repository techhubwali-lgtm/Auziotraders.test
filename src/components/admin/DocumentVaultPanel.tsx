import {
  Building2,
  CheckCircle2,
  Container,
  Download,
  ExternalLink,
  Eye,
  FileImage,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Lock,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  Unlock,
  Upload,
  UploadCloud,
  UserCheck,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { uploadFileAsset } from '../../lib/firebase';
import {
  BALANCE_LOCKED_DOC_TYPES,
  createVaultDocument,
  PERMANENTLY_INTERNAL_DOC_TYPES,
  permanentlyDeleteVaultDocument,
  releaseDocumentWithLockCheck,
  replaceDocumentVersion,
  updateVaultDocumentMetadata,
} from '../../services/enterpriseService';
import { isManagerPlusRole, isSuperAdminRole } from '../../data/permissions';
import {
  ConfirmModal,
  EmptyState,
  PaginationBar,
  SlideDrawer,
  StatusBadge,
  useModalEscapeAndLock,
} from '../ui/DesignSystem';
import { formatDate } from '../../utils/formatters';
import type {
  ContainerShipment,
  DocumentLinkType,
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
  containers?: ContainerShipment[];
  users?: UserProfile[];
  financeRecords: FinanceRecord[];
  currentUser: UserProfile | null;
  currentRole: UserRole;
  canUpload: boolean;
  onToast: (msg: string) => void;
}

const DOC_CATEGORIES: Array<{
  value: ExportDocType;
  label: string;
  shortLabel: string;
  internalLocked?: boolean;
  balanceLocked?: boolean;
}> = [
  { value: 'bill_of_lading', label: 'Bill of Lading (Balance-Locked)', shortLabel: 'Bill of Lading', balanceLocked: true },
  { value: 'export_certificate', label: 'Export Certificate (Balance-Locked)', shortLabel: 'Export Cert', balanceLocked: true },
  { value: 'shipping_manifest', label: 'Container / Shipping Manifest', shortLabel: 'Manifest' },
  { value: 'proforma_invoice', label: 'Proforma Invoice', shortLabel: 'Proforma Invoice' },
  { value: 'commercial_invoice', label: 'Commercial Invoice', shortLabel: 'Commercial Invoice' },
  { value: 'english_translation', label: 'English Translation', shortLabel: 'Translation' },
  { value: 'auction_sheet', label: 'Auction Sheet', shortLabel: 'Auction Sheet' },
  { value: 'inspection_report', label: 'Inspection Report', shortLabel: 'Inspection' },
  { value: 'shipping_instruction', label: 'Shipping Instruction', shortLabel: 'Shipping Instr.' },
  { value: 'payment_receipt', label: 'Payment Receipt / TT Slip', shortLabel: 'Payment Receipt' },
  { value: 'kyc_document', label: 'Client KYC / Passport / Company Reg', shortLabel: 'Client KYC' },
  { value: 'company_document', label: 'General / Company Document', shortLabel: 'Company Doc' },
  { value: 'auction_purchase_invoice', label: 'Auction Purchase Invoice (Internal Only)', shortLabel: 'Auction Purchase', internalLocked: true },
  { value: 'internal_cost_sheet', label: 'Internal Cost Sheet (Internal Only)', shortLabel: 'Cost Sheet', internalLocked: true },
];

const LINK_TYPE_META: Record<
  DocumentLinkType,
  { label: string; shortLabel: string; description: string; icon: typeof Package }
> = {
  order: {
    label: 'Export Order',
    shortLabel: 'Order',
    description: 'Link to an export order (optional)',
    icon: Package,
  },
  container: {
    label: 'Container / Shipment',
    shortLabel: 'Container',
    description: 'B/L, manifest, or vessel docs',
    icon: Container,
  },
  client: {
    label: 'Client / KYC',
    shortLabel: 'Client / KYC',
    description: 'Passport, ID, company reg',
    icon: UserCheck,
  },
  company: {
    label: 'General / Company',
    shortLabel: 'Company',
    description: 'Templates, licenses, price lists',
    icon: Building2,
  },
};

const ACCEPTED_FILE_EXTENSIONS = '.pdf,.jpg,.jpeg,.png,.webp,.xlsx,.xls,.docx,.doc';

const PAGE_SIZE = 25;

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getFileKind(fileName: string, mimeType?: string, fileUrl?: string): 'pdf' | 'image' | 'spreadsheet' | 'word' | 'other' {
  const lower = (fileName || '').toLowerCase();
  const mime = (mimeType || '').toLowerCase();
  const url = (fileUrl || '').toLowerCase();
  if (mime.includes('pdf') || lower.endsWith('.pdf') || url.startsWith('data:application/pdf')) {
    return 'pdf';
  }
  if (
    mime.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|bmp)$/i.test(lower) ||
    url.startsWith('data:image/')
  ) {
    return 'image';
  }
  if (mime.includes('spreadsheet') || mime.includes('excel') || /\.(xlsx|xls|csv)$/i.test(lower)) {
    return 'spreadsheet';
  }
  if (mime.includes('word') || /\.(docx|doc)$/i.test(lower)) {
    return 'word';
  }
  return 'other';
}

function resolveDocumentLinkType(doc: ExportDocument): DocumentLinkType {
  if (doc.linkType) return doc.linkType;
  if (doc.orderId || doc.orderNumber) return 'order';
  if (doc.containerId || doc.containerNumber) return 'container';
  if (doc.customerId || doc.clientName) return 'client';
  return 'company';
}

export function DocumentVaultPanel({
  documents,
  orders,
  containers = [],
  users = [],
  financeRecords,
  currentUser,
  currentRole,
  canUpload,
  onToast,
}: DocumentVaultPanelProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [linkFilter, setLinkFilter] = useState<'ALL' | DocumentLinkType>('ALL');
  const [visibilityFilter, setVisibilityFilter] = useState<'ALL' | 'internal' | 'balance_locked' | 'released'>('ALL');
  const [page, setPage] = useState(1);

  // Upload Drawer state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [linkType, setLinkType] = useState<DocumentLinkType>('order');
  const [orderId, setOrderId] = useState('');
  const [containerId, setContainerId] = useState('');
  const [clientUid, setClientUid] = useState('');
  const [docType, setDocType] = useState<ExportDocType>('export_certificate');
  const [title, setTitle] = useState('');
  const [chassisCode, setChassisCode] = useState('');
  const [notes, setNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Preview modal, Detail drawer, Override modal, Super Admin delete modal
  const [previewDoc, setPreviewDoc] = useState<ExportDocument | null>(null);
  const [selectedDoc, setSelectedDoc] = useState<ExportDocument | null>(null);
  const [overrideTarget, setOverrideTarget] = useState<{
    doc: ExportDocument;
    balanceUsd: number;
  } | null>(null);
  const [overrideReason, setOverrideReason] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ExportDocument | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [bulkUploading, setBulkUploading] = useState(false);
  const [editingDoc, setEditingDoc] = useState<ExportDocument | null>(null);
  const [editDocForm, setEditDocForm] = useState({
    title: '',
    docType: 'export_certificate' as ExportDocType,
    linkType: 'order' as DocumentLinkType,
    orderId: '',
    orderNumber: '',
    containerId: '',
    containerNumber: '',
    customerId: '',
    clientName: '',
    chassisCode: '',
    isCustomerVisible: false,
    notes: '',
  });
  const [savingDocEdit, setSavingDocEdit] = useState(false);

  useModalEscapeAndLock(Boolean(previewDoc), () => setPreviewDoc(null));

  const isSuperAdmin = isSuperAdminRole(currentRole, currentUser);
  const canToggleRelease =
    isSuperAdmin || currentRole === 'accounts' || isManagerPlusRole(currentRole) || canUpload;
  const canUnlockBalanceLocked =
    isSuperAdmin || currentRole === 'accounts' || isManagerPlusRole(currentRole);

  const activeOrders = useMemo(() => orders.filter((o) => !o.archived), [orders]);
  const activeContainers = useMemo(() => containers.filter((c) => !c.archived), [containers]);
  const clientUsers = useMemo(
    () =>
      users
        .filter((u) => !u.archived && (u.role === 'customer' || u.role === 'dealer'))
        .sort((a, b) => (a.companyName || a.displayName).localeCompare(b.companyName || b.displayName)),
    [users]
  );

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
        (d) =>
          !PERMANENTLY_INTERNAL_DOC_TYPES.includes(d.docType) &&
          (myOrderIds.has(d.orderId) || resolveDocumentLinkType(d) === 'company')
      );
    }
    return visible;
  }, [documents, orders, currentRole, currentUser]);

  const isDocBalanceLocked = (d: ExportDocument): boolean => {
    if (d.isCustomerVisible) return false;
    if (!BALANCE_LOCKED_DOC_TYPES.includes(d.docType)) return false;
    if (!d.orderId) return false;
    return (balanceByOrderId[d.orderId] ?? 0) > 0;
  };

  const summaryCounts = useMemo(() => {
    let internalOnly = 0;
    let balanceLocked = 0;
    let released = 0;
    for (const d of activeDocs) {
      if (d.isCustomerVisible) {
        released++;
      } else if (isDocBalanceLocked(d)) {
        balanceLocked++;
      } else {
        internalOnly++;
      }
    }
    return {
      total: activeDocs.length,
      internalOnly,
      balanceLocked,
      released,
    };
  }, [activeDocs, balanceByOrderId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeDocs.filter((d) => {
      if (categoryFilter !== 'ALL' && d.docType !== categoryFilter) return false;
      const dLinkType = resolveDocumentLinkType(d);
      if (linkFilter !== 'ALL' && dLinkType !== linkFilter) return false;

      if (visibilityFilter === 'released' && !d.isCustomerVisible) return false;
      if (visibilityFilter === 'balance_locked' && !isDocBalanceLocked(d)) return false;
      if (
        visibilityFilter === 'internal' &&
        (d.isCustomerVisible || isDocBalanceLocked(d))
      ) {
        return false;
      }

      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        (d.orderNumber || '').toLowerCase().includes(q) ||
        (d.containerNumber || '').toLowerCase().includes(q) ||
        (d.clientName || '').toLowerCase().includes(q) ||
        (d.chassisCode || '').toLowerCase().includes(q) ||
        d.fileName.toLowerCase().includes(q)
      );
    });
  }, [activeDocs, search, categoryFilter, linkFilter, visibilityFilter, balanceByOrderId]);

  const paged = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page]
  );

  const hasActiveFilters =
    search.trim().length > 0 ||
    categoryFilter !== 'ALL' ||
    linkFilter !== 'ALL' ||
    visibilityFilter !== 'ALL';

  const resetFilters = () => {
    setSearch('');
    setCategoryFilter('ALL');
    setLinkFilter('ALL');
    setVisibilityFilter('ALL');
    setPage(1);
  };

  const resetUploadForm = () => {
    setLinkType('order');
    setOrderId('');
    setContainerId('');
    setClientUid('');
    setDocType('export_certificate');
    setTitle('');
    setChassisCode('');
    setNotes('');
    setSelectedFile(null);
    setIsDragging(false);
  };

  const handleLinkTypeSwitch = (next: DocumentLinkType) => {
    setLinkType(next);
    setOrderId('');
    setContainerId('');
    setClientUid('');
    setChassisCode('');
    if (next === 'container') {
      setDocType('bill_of_lading');
    } else if (next === 'client') {
      setDocType('kyc_document');
    } else if (next === 'company') {
      setDocType('company_document');
    } else if (docType === 'kyc_document' || docType === 'company_document') {
      setDocType('export_certificate');
    }
  };

  const handleOrderSelect = (nextOrderId: string) => {
    setOrderId(nextOrderId);
    const ord = activeOrders.find((o) => o.id === nextOrderId);
    if (ord) {
      setChassisCode((ord.chassisCode || ord.vehicleStockCode || '').toUpperCase());
    } else {
      setChassisCode('');
    }
  };

  const handleContainerSelect = (nextContainerId: string) => {
    setContainerId(nextContainerId);
    const cnt = activeContainers.find((c) => c.id === nextContainerId);
    if (cnt) {
      const linkedOrders = activeOrders.filter((o) => cnt.orderIds.includes(o.id));
      const codes = linkedOrders
        .map((o) => o.chassisCode || o.vehicleStockCode)
        .filter(Boolean)
        .slice(0, 3);
      setChassisCode((codes.length > 0 ? codes.join(', ') : cnt.containerNumber).toUpperCase());
    } else {
      setChassisCode('');
    }
  };

  const handleFileChosen = (file: File | null) => {
    if (!file) return;
    setSelectedFile(file);
    if (!title.trim()) {
      setTitle(file.name.replace(/\.[^.]+$/, ''));
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      onToast('Attach or drop a file before saving to the vault.');
      return;
    }

    const ord = linkType === 'order' ? activeOrders.find((o) => o.id === orderId) : undefined;
    const cnt =
      linkType === 'container' ? activeContainers.find((c) => c.id === containerId) : undefined;
    const client =
      linkType === 'client' ? clientUsers.find((u) => u.uid === clientUid) : undefined;

    const folderKey =
      ord?.orderNumber ||
      cnt?.containerNumber ||
      (client ? `client_${client.uid.slice(0, 10)}` : 'company');

    const catMeta = DOC_CATEGORIES.find((c) => c.value === docType);
    const defaultTitle =
      title.trim() ||
      selectedFile.name.replace(/\.[^.]+$/, '') ||
      `${catMeta?.shortLabel || 'Document'}${ord ? ` — ${ord.orderNumber}` : cnt ? ` — ${cnt.containerNumber}` : ''}`;

    setUploading(true);
    try {
      const uploaded = await uploadFileAsset(`documents/${folderKey}`, selectedFile);
      await createVaultDocument({
        linkType,
        orderId: ord?.id || '',
        orderNumber: ord?.orderNumber || '',
        customerId: ord?.customerId || client?.uid || '',
        clientName:
          ord
            ? ord.customerCompany || ord.customerName
            : client
            ? client.companyName || client.displayName
            : '',
        chassisCode: chassisCode.trim() || ord?.chassisCode || ord?.vehicleStockCode || '',
        containerId: cnt?.id || ord?.containerId || '',
        containerNumber: cnt?.containerNumber || ord?.containerNumber || '',
        title: defaultTitle,
        docType,
        fileName: uploaded.fileName,
        fileUrl: uploaded.url,
        fileSizeBytes: selectedFile.size,
        mimeType: selectedFile.type || '',
        uploadedByName: currentUser?.displayName || currentUser?.email || 'Staff',
        notes,
        actorRole: currentRole,
      });
      onToast(`Saved "${defaultTitle}" to Documents Vault (Internal Only by default).`);
      setUploadOpen(false);
      resetUploadForm();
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
        const ord = activeOrders.find(
          (o) =>
            lowerName.includes(o.orderNumber.toLowerCase()) ||
            (o.vehicleStockCode && lowerName.includes(o.vehicleStockCode.toLowerCase())) ||
            (o.chassisCode && lowerName.includes(o.chassisCode.toLowerCase()))
        );
        const cnt = !ord
          ? activeContainers.find((c) => lowerName.includes(c.containerNumber.toLowerCase()))
          : undefined;

        const guessedType: ExportDocType = lowerName.includes('bl')
          ? 'bill_of_lading'
          : lowerName.includes('manifest')
          ? 'shipping_manifest'
          : lowerName.includes('export')
          ? 'export_certificate'
          : lowerName.includes('inv')
          ? 'commercial_invoice'
          : lowerName.includes('auc')
          ? 'auction_sheet'
          : ord || cnt
          ? 'inspection_report'
          : 'company_document';

        const folderKey = ord?.orderNumber || cnt?.containerNumber || 'company';
        const uploaded = await uploadFileAsset(`documents/${folderKey}`, file);
        await createVaultDocument({
          linkType: ord ? 'order' : cnt ? 'container' : 'company',
          orderId: ord?.id || '',
          orderNumber: ord?.orderNumber || '',
          customerId: ord?.customerId || '',
          clientName: ord ? ord.customerCompany || ord.customerName : '',
          chassisCode: ord?.chassisCode || ord?.vehicleStockCode || cnt?.containerNumber || '',
          containerId: cnt?.id || ord?.containerId || '',
          containerNumber: cnt?.containerNumber || ord?.containerNumber || '',
          title: file.name.replace(/\.[^.]+$/, ''),
          docType: guessedType,
          fileName: uploaded.fileName,
          fileUrl: uploaded.url,
          fileSizeBytes: file.size,
          mimeType: file.type || '',
          uploadedByName: currentUser?.displayName || 'Staff',
          notes: ord || cnt ? 'Auto-matched via bulk upload filename' : 'Uploaded as General / Company Document',
          actorRole: currentRole,
        });
        matched++;
      }
      onToast(`Uploaded ${matched} document(s) to vault (all default to Internal Only).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Bulk upload failed.');
    } finally {
      setBulkUploading(false);
    }
  };

  const handleToggleRelease = async (docItem: ExportDocument) => {
    if (PERMANENTLY_INTERNAL_DOC_TYPES.includes(docItem.docType)) {
      onToast('Internal cost sheets and auction purchase invoices cannot be released to customers.');
      return;
    }

    const nextVisible = !docItem.isCustomerVisible;
    const balanceUsd = docItem.orderId ? (balanceByOrderId[docItem.orderId] ?? 0) : 0;

    if (
      nextVisible &&
      BALANCE_LOCKED_DOC_TYPES.includes(docItem.docType) &&
      balanceUsd > 0
    ) {
      if (!canUnlockBalanceLocked) {
        onToast(
          `Blocked: $${balanceUsd.toLocaleString()} balance due on ${docItem.orderNumber}. Only Super Admin, Finance, or Management can unlock release.`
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
      onToast(res.error || 'Release update failed');
      return;
    }
    onToast(
      nextVisible
        ? `Released "${docItem.title}" to Customer Portal.`
        : `Locked "${docItem.title}" back to Internal Only.`
    );
  };

  const handleReplaceFile = async (docItem: ExportDocument, file: File | null) => {
    if (!file) return;
    const folderKey = docItem.orderNumber || docItem.containerNumber || 'company';
    const uploaded = await uploadFileAsset(`documents/${folderKey}`, file);
    await replaceDocumentVersion({
      docRecord: docItem,
      newFileName: uploaded.fileName,
      newFileUrl: uploaded.url,
      actorRole: currentRole,
      actorName: currentUser?.displayName || 'Staff',
    });
    onToast(`Uploaded v${(docItem.version || 1) + 1} for "${docItem.title}".`);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await permanentlyDeleteVaultDocument({
        docRecord: deleteTarget,
        actorRole: currentRole,
        actorName: currentUser?.displayName || currentUser?.email || 'Super Admin',
      });
      onToast(`Permanently deleted "${deleteTarget.title}" from Firestore.`);
      if (selectedDoc?.id === deleteTarget.id) setSelectedDoc(null);
      if (previewDoc?.id === deleteTarget.id) setPreviewDoc(null);
      setDeleteTarget(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete document.');
    } finally {
      setDeleting(false);
    }
  };

  const renderLinkedRecordCell = (d: ExportDocument) => {
    const lType = resolveDocumentLinkType(d);
    if (lType === 'order' && (d.orderNumber || d.orderId)) {
      const ord = orders.find((o) => o.id === d.orderId);
      return (
        <div>
          <div className="inline-flex items-center gap-1.5 font-semibold text-[#0F172A] tabular-nums">
            <Package className="h-3.5 w-3.5 text-[#DC2626] shrink-0" />
            <span>{d.orderNumber || d.orderId}</span>
          </div>
          <div className="text-[12px] text-[#64748B] truncate max-w-[200px]">
            {d.clientName || ord?.customerCompany || ord?.customerName || 'Export Order'}
          </div>
        </div>
      );
    }
    if (lType === 'container' && (d.containerNumber || d.containerId)) {
      const cnt = containers.find((c) => c.id === d.containerId);
      return (
        <div>
          <div className="inline-flex items-center gap-1.5 font-semibold text-[#0F172A] tabular-nums">
            <Container className="h-3.5 w-3.5 text-blue-600 shrink-0" />
            <span>{d.containerNumber || cnt?.containerNumber || d.containerId}</span>
          </div>
          <div className="text-[12px] text-[#64748B]">
            {cnt ? `${cnt.loadingPort} → ${cnt.dischargePort}` : 'Container Shipment'}
          </div>
        </div>
      );
    }
    if (lType === 'client' && (d.clientName || d.customerId)) {
      const u = users.find((x) => x.uid === d.customerId);
      return (
        <div>
          <div className="inline-flex items-center gap-1.5 font-semibold text-[#0F172A]">
            <UserCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            <span>{d.clientName || u?.companyName || u?.displayName || 'Client KYC'}</span>
          </div>
          <div className="text-[12px] text-[#64748B]">Client / KYC File</div>
        </div>
      );
    }
    return (
      <div>
        <div className="inline-flex items-center gap-1.5 font-medium text-[#475569]">
          <Building2 className="h-3.5 w-3.5 text-[#64748B] shrink-0" />
          <span>General / Company</span>
        </div>
        <div className="text-[12px] text-[#94A3B8]">Company Vault</div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold text-[#0F172A]">Documents Vault</h1>
          <p className="text-[14px] text-[#64748B]">
            Upload, organize, preview, and release export certificates, Bills of Lading, container manifests, client KYC, and company documents.
          </p>
        </div>
        {canUpload && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="auzio-btn-secondary cursor-pointer">
              <Upload className="h-4 w-4" /> {bulkUploading ? 'Uploading...' : 'Bulk Upload'}
              <input
                type="file"
                multiple
                accept={ACCEPTED_FILE_EXTENSIONS}
                onChange={(e) => {
                  void handleBulkUpload(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                resetUploadForm();
                setUploadOpen(true);
              }}
              className="auzio-btn-primary"
            >
              <Plus className="h-4 w-4" /> Upload Document
            </button>
          </div>
        )}
      </div>

      {/* 4 Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => {
            setVisibilityFilter('ALL');
            setPage(1);
          }}
          className={`rounded-xl border bg-white p-4 text-left shadow-sm transition-all cursor-pointer ${
            visibilityFilter === 'ALL'
              ? 'border-[#0F172A] ring-2 ring-[#0F172A]/15'
              : 'border-[#E2E8F0] hover:border-[#CBD5E1]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-[#64748B]">Total Documents</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-[#0F172A]">
              <FolderOpen className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-[26px] font-bold text-[#0F172A] tabular-nums">
            {summaryCounts.total}
          </div>
          <div className="mt-0.5 text-[12px] text-[#64748B]">All files stored in vault</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setVisibilityFilter(visibilityFilter === 'internal' ? 'ALL' : 'internal');
            setPage(1);
          }}
          className={`rounded-xl border bg-white p-4 text-left shadow-sm transition-all cursor-pointer ${
            visibilityFilter === 'internal'
              ? 'border-[#DC2626] ring-2 ring-[#DC2626]/15'
              : 'border-[#E2E8F0] hover:border-[#CBD5E1]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-[#64748B]">Internal Only</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-[#475569]">
              <Lock className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-[26px] font-bold text-[#0F172A] tabular-nums">
            {summaryCounts.internalOnly}
          </div>
          <div className="mt-0.5 text-[12px] text-[#64748B]">Staff-private &amp; company docs</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setVisibilityFilter(visibilityFilter === 'balance_locked' ? 'ALL' : 'balance_locked');
            setPage(1);
          }}
          className={`rounded-xl border bg-white p-4 text-left shadow-sm transition-all cursor-pointer ${
            visibilityFilter === 'balance_locked'
              ? 'border-[#D97706] ring-2 ring-[#D97706]/20'
              : 'border-[#E2E8F0] hover:border-[#CBD5E1]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-[#64748B]">Balance-Locked</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
              <ShieldAlert className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-[26px] font-bold text-[#0F172A] tabular-nums">
            {summaryCounts.balanceLocked}
          </div>
          <div className="mt-0.5 text-[12px] text-[#64748B]">B/L &amp; Export Certs awaiting balance</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setVisibilityFilter(visibilityFilter === 'released' ? 'ALL' : 'released');
            setPage(1);
          }}
          className={`rounded-xl border bg-white p-4 text-left shadow-sm transition-all cursor-pointer ${
            visibilityFilter === 'released'
              ? 'border-emerald-600 ring-2 ring-emerald-600/20'
              : 'border-[#E2E8F0] hover:border-[#CBD5E1]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-[#64748B]">Released to Customer Portal</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 text-[26px] font-bold text-[#0F172A] tabular-nums">
            {summaryCounts.released}
          </div>
          <div className="mt-0.5 text-[12px] text-[#64748B]">Visible &amp; downloadable by buyer</div>
        </button>
      </div>

      {/* Search & Filter Bar */}
      <div className="auzio-card p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search title, order #, container #, client, chassis, file name..."
            className="auzio-input pl-9"
          />
        </div>
        <select
          value={linkFilter}
          onChange={(e) => {
            setLinkFilter(e.target.value as 'ALL' | DocumentLinkType);
            setPage(1);
          }}
          className="auzio-input w-auto min-w-[160px]"
        >
          <option value="ALL">All Link Types</option>
          <option value="order">Export Orders</option>
          <option value="container">Containers / Shipments</option>
          <option value="client">Client / KYC</option>
          <option value="company">General / Company</option>
        </select>
        <select
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setPage(1);
          }}
          className="auzio-input w-auto min-w-[210px]"
        >
          <option value="ALL">All Categories ({activeDocs.length})</option>
          {DOC_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.shortLabel}
            </option>
          ))}
        </select>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-[12px] font-semibold text-[#475569] hover:text-[#0F172A] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset
          </button>
        )}
      </div>

      {/* Document Table */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title={hasActiveFilters ? 'No matching documents' : 'No documents in vault yet'}
          description={
            hasActiveFilters
              ? 'Try clearing your search or visibility filters to see all stored documents.'
              : 'Upload Bills of Lading, Export Certificates, container manifests, client KYC files, or company templates.'
          }
          actionLabel={hasActiveFilters ? 'Reset Filters' : canUpload ? 'Upload First Document' : undefined}
          onAction={
            hasActiveFilters
              ? resetFilters
              : canUpload
              ? () => {
                  resetUploadForm();
                  setUploadOpen(true);
                }
              : undefined
          }
        />
      ) : (
        <div className="auzio-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-[#F8FAFC] border-b border-[#E2E8F0]">
                <tr className="text-[12px] font-semibold text-[#64748B]">
                  <th className="px-4 py-3">Document Title &amp; Category</th>
                  <th className="px-4 py-3">Linked Order / Container / Client</th>
                  <th className="px-4 py-3">Chassis / Stock Code</th>
                  <th className="px-4 py-3">Visibility Status</th>
                  <th className="px-4 py-3">Upload Date</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] text-[14px]">
                {paged.map((d) => {
                  const permanentlyLocked = PERMANENTLY_INTERNAL_DOC_TYPES.includes(d.docType);
                  const balanceUsd = d.orderId ? (balanceByOrderId[d.orderId] ?? 0) : 0;
                  const balanceBlocked = isDocBalanceLocked(d);
                  const catInfo = DOC_CATEGORIES.find((c) => c.value === d.docType);
                  const kind = getFileKind(d.fileName, d.mimeType, d.fileUrl);
                  const sizeLabel = formatFileSize(d.fileSizeBytes);

                  return (
                    <tr
                      key={d.id}
                      onClick={() => setSelectedDoc(d)}
                      className="cursor-pointer hover:bg-[#F8FAFC] transition-colors"
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex items-start gap-2.5">
                          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]">
                            {kind === 'image' ? (
                              <FileImage className="h-4 w-4 text-blue-600" />
                            ) : kind === 'spreadsheet' ? (
                              <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                            ) : (
                              <FileText className="h-4 w-4 text-[#DC2626]" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-[#0F172A]">{d.title}</span>
                              <span className="inline-flex items-center rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[11px] font-semibold text-[#475569]">
                                {catInfo?.shortLabel || d.docType}
                              </span>
                              {(d.version || 1) > 1 && (
                                <span className="text-[11px] font-medium text-[#64748B] tabular-nums">
                                  v{d.version}
                                </span>
                              )}
                            </div>
                            <div className="text-[12px] text-[#64748B] truncate max-w-[280px]">
                              {d.fileName}
                              {sizeLabel ? ` · ${sizeLabel}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">{renderLinkedRecordCell(d)}</td>
                      <td className="px-4 py-3.5 tabular-nums">
                        {d.chassisCode ? (
                          <span className="inline-block rounded border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 font-mono text-[12px] font-semibold text-[#0F172A]">
                            {d.chassisCode}
                          </span>
                        ) : (
                          <span className="text-[12px] text-[#94A3B8]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        {permanentlyLocked ? (
                          <StatusBadge tone="red">
                            <Lock className="h-3 w-3" /> Internal Only
                          </StatusBadge>
                        ) : d.isCustomerVisible ? (
                          <StatusBadge tone="green">
                            <Unlock className="h-3 w-3" /> Released to Buyer
                          </StatusBadge>
                        ) : balanceBlocked ? (
                          <div className="space-y-0.5">
                            <StatusBadge tone="amber">
                              <ShieldAlert className="h-3 w-3" /> Balance-Locked
                            </StatusBadge>
                            <div className="text-[11px] font-medium text-amber-700 tabular-nums">
                              ${balanceUsd.toLocaleString()} due
                            </div>
                          </div>
                        ) : (
                          <StatusBadge tone="neutral">
                            <Lock className="h-3 w-3" /> Internal Only
                          </StatusBadge>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-[12px] text-[#64748B] whitespace-nowrap">
                        <div className="font-medium text-[#0F172A]">{formatDate(d.createdAt)}</div>
                        <div>by {d.uploadedByName}</div>
                      </td>
                      <td
                        className="px-4 py-3.5 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          {/* Preview */}
                          <button
                            type="button"
                            onClick={() => setPreviewDoc(d)}
                            title="Preview document"
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-[12px] font-semibold text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5 text-[#64748B]" />
                            <span className="hidden xl:inline">Preview</span>
                          </button>

                          {/* Release to Buyer / Lock Toggle */}
                          {!permanentlyLocked && canToggleRelease && (
                            <button
                              type="button"
                              onClick={() => void handleToggleRelease(d)}
                              title={
                                d.isCustomerVisible
                                  ? 'Lock document back to Internal Only'
                                  : balanceBlocked
                                  ? 'Unlock Balance-Locked document & Release to Buyer'
                                  : 'Release to Customer Portal'
                              }
                              className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[12px] font-semibold cursor-pointer transition-colors ${
                                d.isCustomerVisible
                                  ? 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:bg-slate-100'
                                  : balanceBlocked
                                  ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                  : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              }`}
                            >
                              {d.isCustomerVisible ? (
                                <>
                                  <Lock className="h-3.5 w-3.5" />
                                  <span className="hidden 2xl:inline">Lock</span>
                                </>
                              ) : (
                                <>
                                  <Unlock className="h-3.5 w-3.5" />
                                  <span className="hidden 2xl:inline">
                                    {balanceBlocked ? 'Unlock' : 'Release'}
                                  </span>
                                </>
                              )}
                            </button>
                          )}

                          {/* Download */}
                          <a
                            href={d.fileUrl}
                            download={d.fileName}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-[#F8FAFC]"
                            title="Download file"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </a>

                          {/* Upload New Version */}
                          {canUpload && (
                            <label
                              title="Upload new version"
                              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-[#F8FAFC]"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              <input
                                type="file"
                                accept={ACCEPTED_FILE_EXTENSIONS}
                                onChange={(e) => {
                                  void handleReplaceFile(d, e.target.files?.[0] || null);
                                  e.target.value = '';
                                }}
                                className="hidden"
                              />
                            </label>
                          )}

                          {/* Super Admin-only Edit & Delete */}
                          {isSuperAdmin && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingDoc(d);
                                  setEditDocForm({
                                    title: d.title || '',
                                    docType: d.docType,
                                    linkType: resolveDocumentLinkType(d),
                                    orderId: d.orderId || '',
                                    orderNumber: d.orderNumber || '',
                                    containerId: d.containerId || '',
                                    containerNumber: d.containerNumber || '',
                                    customerId: d.customerId || '',
                                    clientName: d.clientName || '',
                                    chassisCode: d.chassisCode || '',
                                    isCustomerVisible: Boolean(d.isCustomerVisible),
                                    notes: d.notes || '',
                                  });
                                }}
                                title="Edit document details (Super Admin only)"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#475569] hover:text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(d)}
                                title="Permanently delete document (Super Admin only)"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-white text-[#DC2626] hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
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

      {/* =================================================================== */}
      {/* UPLOAD DOCUMENT SLIDE-OVER DRAWER (Portaled, Never Clipped)         */}
      {/* =================================================================== */}
      <SlideDrawer
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        widthClass="max-w-2xl"
        title="Upload Document"
        subtitle="Files default to Internal Only until released to the Customer Portal."
        footer={
          <>
            <button
              type="button"
              onClick={() => setUploadOpen(false)}
              disabled={uploading}
              className="auzio-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="vault-upload-form"
              disabled={uploading || !selectedFile}
              className="auzio-btn-primary disabled:opacity-50"
            >
              {uploading ? 'Uploading...' : 'Save to Vault'}
            </button>
          </>
        }
      >
        <form id="vault-upload-form" onSubmit={handleUploadSubmit} className="space-y-5">
          {/* Flexible Link To Selector */}
          <div className="space-y-2">
            <label className="block text-[12px] font-semibold text-[#0F172A]">Link To</label>
            <div className="grid grid-cols-2 gap-2">
              {(['order', 'container', 'client', 'company'] as DocumentLinkType[]).map((lt) => {
                const meta = LINK_TYPE_META[lt];
                const Icon = meta.icon;
                const active = linkType === lt;
                return (
                  <button
                    key={lt}
                    type="button"
                    onClick={() => handleLinkTypeSwitch(lt)}
                    className={`flex items-start gap-2.5 rounded-xl border p-2.5 text-left transition-all cursor-pointer ${
                      active
                        ? 'border-[#DC2626] bg-rose-50/60 ring-1 ring-[#DC2626]'
                        : 'border-[#E2E8F0] bg-white hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <Icon
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        active ? 'text-[#DC2626]' : 'text-[#64748B]'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="text-[12px] font-semibold text-[#0F172A] leading-tight">
                        {meta.label}
                      </div>
                      <div className="text-[11px] text-[#64748B] truncate mt-0.5">
                        {meta.description}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Conditional Linked Record Dropdown (Never Forced!) */}
          {linkType === 'order' && (
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Linked Export Order <span className="text-[#94A3B8]">(optional)</span>
              </label>
              <select
                value={orderId}
                onChange={(e) => handleOrderSelect(e.target.value)}
                className="auzio-input"
              >
                <option value="">No specific order linked (optional)...</option>
                {activeOrders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.orderNumber} — {o.vehicleTitle} ({o.customerCompany || o.customerName})
                  </option>
                ))}
              </select>
            </div>
          )}

          {linkType === 'container' && (
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Linked Container / Shipment <span className="text-[#94A3B8]">(optional)</span>
              </label>
              <select
                value={containerId}
                onChange={(e) => handleContainerSelect(e.target.value)}
                className="auzio-input"
              >
                <option value="">Select container / shipment...</option>
                {activeContainers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.containerNumber} — {c.loadingPort} → {c.dischargePort} ({c.orderIds.length} car(s))
                  </option>
                ))}
              </select>
            </div>
          )}

          {linkType === 'client' && (
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Linked Client / Dealer <span className="text-[#94A3B8]">(optional)</span>
              </label>
              <select
                value={clientUid}
                onChange={(e) => setClientUid(e.target.value)}
                className="auzio-input"
              >
                <option value="">Select client / dealer...</option>
                {clientUsers.map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.companyName || u.displayName} ({u.role === 'dealer' ? 'Dealer' : 'Buyer'})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Category */}
          <div>
            <label className="block text-[12px] font-medium text-[#64748B] mb-1">
              Document Category *
            </label>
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

          {/* Document Title & Chassis/Stock Code */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Document Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Original Bill of Lading"
                className="auzio-input"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Chassis / Stock Code
              </label>
              <input
                type="text"
                value={chassisCode}
                onChange={(e) => setChassisCode(e.target.value.toUpperCase())}
                placeholder="Auto-filled from order/container"
                className="auzio-input font-mono text-[13px]"
              />
            </div>
          </div>

          {/* Modern Drag-and-Drop Upload Zone */}
          <div>
            <label className="block text-[12px] font-medium text-[#64748B] mb-1.5">
              Attach File (PDF, JPG, PNG, XLSX, DOCX) *
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_FILE_EXTENSIONS}
              onChange={(e) => handleFileChosen(e.target.files?.[0] || null)}
              className="hidden"
            />
            {!selectedFile ? (
              <div
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const dropped = e.dataTransfer.files?.[0] || null;
                  handleFileChosen(dropped);
                }}
                className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-5 py-7 text-center transition-all cursor-pointer ${
                  isDragging
                    ? 'border-[#DC2626] bg-rose-50/60'
                    : 'border-[#CBD5E1] bg-[#F8FAFC] hover:border-[#94A3B8] hover:bg-slate-50'
                }`}
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white border border-[#E2E8F0] text-[#DC2626] shadow-xs">
                  <UploadCloud className="h-5 w-5" />
                </div>
                <div className="mt-3 text-[13px] font-semibold text-[#0F172A]">
                  Drag &amp; drop a file here, or <span className="text-[#DC2626] underline">browse</span>
                </div>
                <div className="mt-1 text-[12px] text-[#64748B]">
                  Supports PDF, JPG, PNG, XLSX, and DOCX
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-3.5">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white border border-[#E2E8F0] text-[#DC2626]">
                    {getFileKind(selectedFile.name, selectedFile.type) === 'image' ? (
                      <FileImage className="h-5 w-5 text-blue-600" />
                    ) : getFileKind(selectedFile.name, selectedFile.type) === 'spreadsheet' ? (
                      <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
                    ) : (
                      <FileText className="h-5 w-5 text-[#DC2626]" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-[#0F172A] truncate">
                      {selectedFile.name}
                    </div>
                    <div className="text-[12px] text-[#64748B] tabular-nums">
                      {formatFileSize(selectedFile.size)} · Ready to upload
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-[12px] font-semibold text-[#475569] hover:text-[#0F172A] cursor-pointer"
                  >
                    Change
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                    aria-label="Remove file"
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-[#64748B] hover:bg-slate-200/70 hover:text-[#0F172A] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Notes */}
          <div>
            <label className="block text-[12px] font-medium text-[#64748B] mb-1">
              Internal Notes
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional notes, courier tracking reference, or release instructions..."
              className="w-full rounded-lg border border-[#E2E8F0] bg-white p-3 text-[13px] text-[#0F172A] focus:border-[#DC2626] focus:outline-none"
            />
          </div>
        </form>
      </SlideDrawer>

      {/* =================================================================== */}
      {/* IN-APP PDF / IMAGE PREVIEW MODAL (Portaled above everything)        */}
      {/* =================================================================== */}
      {previewDoc &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setPreviewDoc(null);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Preview ${previewDoc.title}`}
              className="auzio-modal-in relative z-10 flex h-[90vh] max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            >
              {/* Viewer Header */}
              <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] bg-[#F8FAFC] px-5 py-3.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-[16px] font-bold text-[#0F172A] truncate">
                      {previewDoc.title}
                    </h3>
                    <span className="rounded bg-white border border-[#E2E8F0] px-2 py-0.5 text-[11px] font-semibold text-[#475569]">
                      {DOC_CATEGORIES.find((c) => c.value === previewDoc.docType)?.shortLabel ||
                        previewDoc.docType}
                    </span>
                  </div>
                  <div className="text-[12px] text-[#64748B] truncate mt-0.5">
                    {previewDoc.fileName}
                    {previewDoc.fileSizeBytes ? ` · ${formatFileSize(previewDoc.fileSizeBytes)}` : ''}
                    {previewDoc.chassisCode ? ` · ${previewDoc.chassisCode}` : ''}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={previewDoc.fileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 text-[12px] font-semibold text-[#0F172A] hover:bg-slate-50"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Open
                  </a>
                  <a
                    href={previewDoc.fileUrl}
                    download={previewDoc.fileName}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0F172A] px-3 text-[12px] font-semibold text-white hover:bg-[#1E293B]"
                  >
                    <Download className="h-3.5 w-3.5" /> Download
                  </a>
                  <button
                    type="button"
                    onClick={() => setPreviewDoc(null)}
                    aria-label="Close preview"
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Viewer Canvas */}
              <div className="flex-1 min-h-0 overflow-auto bg-[#F1F5F9] flex items-center justify-center p-4">
                {getFileKind(previewDoc.fileName, previewDoc.mimeType, previewDoc.fileUrl) === 'image' ? (
                  <img
                    src={previewDoc.fileUrl}
                    alt={previewDoc.title}
                    className="max-h-full max-w-full rounded-lg border border-[#E2E8F0] bg-white object-contain shadow-sm"
                  />
                ) : getFileKind(previewDoc.fileName, previewDoc.mimeType, previewDoc.fileUrl) === 'pdf' ? (
                  <iframe
                    title={previewDoc.title}
                    src={previewDoc.fileUrl}
                    className="h-full w-full rounded-lg border border-[#E2E8F0] bg-white shadow-sm"
                  />
                ) : (
                  <div className="max-w-md rounded-2xl border border-[#E2E8F0] bg-white p-8 text-center shadow-sm space-y-4">
                    <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] text-[#0F172A]">
                      {getFileKind(previewDoc.fileName, previewDoc.mimeType, previewDoc.fileUrl) === 'spreadsheet' ? (
                        <FileSpreadsheet className="h-7 w-7 text-emerald-600" />
                      ) : (
                        <FileText className="h-7 w-7 text-[#DC2626]" />
                      )}
                    </div>
                    <div>
                      <h4 className="text-[16px] font-bold text-[#0F172A]">{previewDoc.fileName}</h4>
                      <p className="mt-1 text-[13px] text-[#64748B]">
                        Inline browser preview is available for PDFs and images. Download this Office document to open it in Excel or Word.
                      </p>
                    </div>
                    <a
                      href={previewDoc.fileUrl}
                      download={previewDoc.fileName}
                      className="auzio-btn-primary inline-flex"
                    >
                      <Download className="h-4 w-4" /> Download {previewDoc.fileName}
                    </a>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* =================================================================== */}
      {/* DOCUMENT DETAIL DRAWER (Version History & Customer View Logs)       */}
      {/* =================================================================== */}
      <SlideDrawer
        open={Boolean(selectedDoc)}
        onClose={() => setSelectedDoc(null)}
        widthClass="max-w-3xl"
        title={selectedDoc?.title || 'Document Details'}
        subtitle={
          selectedDoc
            ? `${
                selectedDoc.orderNumber ||
                selectedDoc.containerNumber ||
                selectedDoc.clientName ||
                'General / Company'
              } · v${selectedDoc.version || 1}`
            : ''
        }
        footer={
          selectedDoc ? (
            <>
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => setDeleteTarget(selectedDoc)}
                  className="auzio-btn-danger mr-auto"
                >
                  <Trash2 className="h-4 w-4" /> Delete Permanently
                </button>
              )}
              <button
                type="button"
                onClick={() => setPreviewDoc(selectedDoc)}
                className="auzio-btn-secondary"
              >
                <Eye className="h-4 w-4" /> Preview
              </button>
              <a
                href={selectedDoc.fileUrl}
                download={selectedDoc.fileName}
                target="_blank"
                rel="noreferrer"
                className="auzio-btn-primary"
              >
                <Download className="h-4 w-4" /> Download
              </a>
            </>
          ) : undefined
        }
      >
        {selectedDoc && (
          <div className="space-y-5">
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-2 text-[13px]">
              <div>
                <span className="text-[#64748B]">File:</span>{' '}
                <strong className="text-[#0F172A]">{selectedDoc.fileName}</strong>
                {selectedDoc.fileSizeBytes ? (
                  <span className="text-[#64748B]"> ({formatFileSize(selectedDoc.fileSizeBytes)})</span>
                ) : null}
              </div>
              <div>
                <span className="text-[#64748B]">Category:</span>{' '}
                <strong className="text-[#0F172A]">
                  {DOC_CATEGORIES.find((c) => c.value === selectedDoc.docType)?.label ||
                    selectedDoc.docType}
                </strong>
              </div>
              {selectedDoc.chassisCode && (
                <div>
                  <span className="text-[#64748B]">Chassis / Stock:</span>{' '}
                  <span className="font-mono font-semibold text-[#0F172A]">
                    {selectedDoc.chassisCode}
                  </span>
                </div>
              )}
              <div>
                <span className="text-[#64748B]">Uploaded by:</span> {selectedDoc.uploadedByName} on{' '}
                {formatDate(selectedDoc.createdAt)}
              </div>
              {selectedDoc.notes && (
                <div>
                  <span className="text-[#64748B]">Notes:</span> {selectedDoc.notes}
                </div>
              )}
              {selectedDoc.overrideReason && (
                <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-amber-800">
                  <strong>Release Override ({selectedDoc.overrideByName}):</strong>{' '}
                  {selectedDoc.overrideReason}
                </div>
              )}
            </div>

            {selectedDoc.previousVersions && selectedDoc.previousVersions.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-[14px] font-semibold text-[#0F172A]">Previous Versions</h4>
                {selectedDoc.previousVersions.map((pv) => (
                  <div
                    key={pv.version}
                    className="flex items-center justify-between rounded-lg border border-[#E2E8F0] px-3 py-2 text-[12px]"
                  >
                    <span>
                      v{pv.version} — {pv.fileName}
                    </span>
                    <span className="text-[#64748B]">{formatDate(pv.replacedAt)}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2">
              <h4 className="flex items-center gap-1.5 text-[14px] font-semibold text-[#0F172A]">
                <Eye className="h-4 w-4" /> Customer View &amp; Download Log
              </h4>
              {!selectedDoc.viewLogs || selectedDoc.viewLogs.length === 0 ? (
                <p className="text-[12px] text-[#64748B]">
                  Not viewed or downloaded by the customer yet.
                </p>
              ) : (
                selectedDoc.viewLogs
                  .slice()
                  .reverse()
                  .map((vl, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between rounded-lg border border-[#E2E8F0] px-3 py-2 text-[12px]"
                    >
                      <span>
                        <strong>{vl.viewerName}</strong> ({vl.action})
                      </span>
                      <span className="text-[#64748B]">{formatDate(vl.timestamp)}</span>
                    </div>
                  ))
              )}
            </div>
          </div>
        )}
      </SlideDrawer>

      {/* Balance-Locked Release Override Modal (Super Admin / Finance / Manager) */}
      <ConfirmModal
        open={Boolean(overrideTarget)}
        title="Unlock Balance-Locked Document"
        description={
          overrideTarget
            ? `Order ${overrideTarget.doc.orderNumber} still shows $${overrideTarget.balanceUsd.toLocaleString()} balance due. Confirm payment clearance or enter an audited release reason to unlock "${overrideTarget.doc.title}" for the buyer.`
            : ''
        }
        confirmLabel="Unlock & Release to Buyer"
        danger={true}
        onCancel={() => setOverrideTarget(null)}
        onConfirm={async () => {
          if (!overrideTarget || !overrideReason.trim()) {
            onToast('Enter a release note or payment clearance confirmation first.');
            return;
          }
          const res = await releaseDocumentWithLockCheck({
            docRecord: overrideTarget.doc,
            nextVisible: true,
            balanceDueUsd: overrideTarget.balanceUsd,
            overrideReason,
            actorRole: currentRole,
            actorName: currentUser?.displayName || 'Finance / Admin',
          });
          if (res.ok) {
            onToast(`Unlocked & released "${overrideTarget.doc.title}" to Customer Portal.`);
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
          placeholder="e.g. Final TT wire verified by Finance — releasing original B/L & Export Certificate..."
          className="w-full rounded-lg border border-[#E2E8F0] p-3 text-[13px] text-[#0F172A]"
        />
      </ConfirmModal>

      {/* Super Admin Permanent Delete Confirmation Modal */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Permanently Delete Document?"
        description={
          deleteTarget
            ? `This will permanently remove "${deleteTarget.title}" (${deleteTarget.fileName}) from the Documents Vault and Cloud Firestore. This action cannot be undone.`
            : ''
        }
        confirmLabel="Delete Permanently"
        danger={true}
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />

      {/* Super Admin Edit Document Metadata Drawer */}
      <SlideDrawer
        open={Boolean(editingDoc)}
        onClose={() => setEditingDoc(null)}
        widthClass="max-w-lg"
        title={editingDoc ? `Edit Document · ${editingDoc.title}` : 'Edit Document'}
        subtitle="Update title, category, linked chassis/order, visibility, and notes"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingDoc(null)}
              className="auzio-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingDocEdit}
              onClick={async () => {
                if (!editingDoc) return;
                setSavingDocEdit(true);
                try {
                  await updateVaultDocumentMetadata({
                    docRecord: editingDoc,
                    updates: editDocForm,
                    actorRole: currentRole,
                    actorName: currentUser?.displayName || 'Super Admin',
                  });
                  onToast(`Updated document "${editDocForm.title}".`);
                  setEditingDoc(null);
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Failed to update document.');
                } finally {
                  setSavingDocEdit(false);
                }
              }}
              className="auzio-btn-primary"
            >
              {savingDocEdit ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">
              Document Title
            </label>
            <input
              type="text"
              value={editDocForm.title}
              onChange={(e) => setEditDocForm((f) => ({ ...f, title: e.target.value }))}
              className="auzio-input w-full"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">
                Document Category
              </label>
              <select
                value={editDocForm.docType}
                onChange={(e) =>
                  setEditDocForm((f) => ({ ...f, docType: e.target.value as ExportDocType }))
                }
                className="auzio-input w-full"
              >
                {DOC_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">
                Chassis / Stock Code
              </label>
              <input
                type="text"
                value={editDocForm.chassisCode}
                onChange={(e) =>
                  setEditDocForm((f) => ({ ...f, chassisCode: e.target.value.toUpperCase() }))
                }
                className="auzio-input w-full font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">Notes</label>
            <textarea
              rows={3}
              value={editDocForm.notes}
              onChange={(e) => setEditDocForm((f) => ({ ...f, notes: e.target.value }))}
              className="auzio-input w-full"
            />
          </div>
        </div>
      </SlideDrawer>
    </div>
  );
}
