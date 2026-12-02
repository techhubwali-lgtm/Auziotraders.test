import {
  Bot,
  Check,
  Copy,
  Download,
  FileSearch,
  History,
  Mail,
  Send,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { canViewCompanyProfit } from '../../data/permissions';
import { auth } from '../../lib/firebase';
import { formatDateTime } from '../../utils/formatters';
import type {
  CompanySettings,
  ExportOrder,
  FinanceRecord,
  Inquiry,
  Quotation,
  SourcingRequest,
  UserProfile,
  UserRole,
  Vehicle,
} from '../../types/portal';

type AiToolMode = 'daily_report' | 'sales_followup' | 'document_extract' | 'business_chat';

interface AiHistoryEntry {
  id: string;
  tool: AiToolMode;
  prompt: string;
  output: string;
  createdAt: string;
  fileName?: string;
}

interface AiAutomationPanelProps {
  role?: UserRole;
  currentUser?: UserProfile | null;
  companySettings?: CompanySettings;
  vehicles: Vehicle[];
  users: UserProfile[];
  sourcingRequests: SourcingRequest[];
  quotations: Quotation[];
  orders: ExportOrder[];
  inquiries: Inquiry[];
  financeRecords: FinanceRecord[];
  initialTool?: AiToolMode;
  initialPrompt?: string;
}

export function AiAutomationPanel({
  role = 'sales',
  currentUser = null,
  companySettings,
  vehicles,
  users,
  sourcingRequests,
  quotations,
  orders,
  inquiries,
  financeRecords,
  initialTool = 'daily_report',
  initialPrompt = '',
}: AiAutomationPanelProps) {
  const isSalesRep = role === 'sales';
  const showFinanceContext = canViewCompanyProfit(role, currentUser);
  const dailyLimit = companySettings?.aiDailyLimitPerUser || 25;

  const [tool, setTool] = useState<AiToolMode>(
    isSalesRep && initialTool === 'daily_report' ? 'sales_followup' : initialTool
  );
  const [prompt, setPrompt] = useState(
    initialPrompt ||
      (isSalesRep
        ? 'Draft a professional follow-up email and WhatsApp message for my latest buyer lead.'
        : 'Generate today’s executive Daily Business Report covering orders, pending quotations, shipping pipeline, and top 3 priorities.')
  );
  const [selectedInquiryId, setSelectedInquiryId] = useState(inquiries[0]?.id || '');
  const [attachmentFile, setAttachmentFile] = useState<{
    name: string;
    mimeType: string;
    base64: string;
  } | null>(null);
  const [usageToday, setUsageToday] = useState<number>(0);
  const [output, setOutput] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [history, setHistory] = useState<AiHistoryEntry[]>([]);

  useEffect(() => {
    let active = true;
    const loadUsage = async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) return;
        const res = await fetch('/api/admin/ai-usage', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = (await res.json()) as { ok: boolean; usageToday?: number };
        if (active && data.ok && typeof data.usageToday === 'number') {
          setUsageToday(data.usageToday);
        }
      } catch {
        // non-blocking
      }
    };
    void loadUsage();
    return () => {
      active = false;
    };
  }, []);

  // Strict role-scoped inquiries
  const scopedInquiries = isSalesRep
    ? inquiries.filter(
        (i) =>
          !i.assignedRepUid ||
          i.assignedRepUid === currentUser?.uid ||
          i.assignedRepEmail === currentUser?.email
      )
    : inquiries;

  const scopedOrders = isSalesRep
    ? orders.filter((o) => !o.archived && o.assignedRepUid === currentUser?.uid)
    : orders.filter((o) => !o.archived);

  const scopedQuotations = isSalesRep
    ? quotations.filter((q) => q.createdByUid === currentUser?.uid)
    : quotations;

  const buildLiveSnapshot = (): string => {
    const lines = [
      `Date: ${new Date().toISOString().slice(0, 10)}`,
      `Caller Role: ${role}`,
      `Available Inventory: ${vehicles.filter((v) => !v.archived && v.status === 'available').length} available, ${vehicles.filter((v) => !v.archived && v.status === 'reserved').length} reserved, ${vehicles.filter((v) => !v.archived && v.status === 'sold').length} sold.`,
      `Scoped Inquiries: ${scopedInquiries.length} total (${scopedInquiries.filter((i) => i.status === 'received').length} newly received).`,
      `Scoped Quotations: ${scopedQuotations.length} total (${scopedQuotations.filter((q) => q.status === 'sent').length} sent, ${scopedQuotations.filter((q) => q.status === 'approved').length} approved).`,
      `Scoped Orders: ${scopedOrders.length} total, aggregate CIF $${scopedOrders.reduce((s, o) => s + (o.totalCifUsd || 0), 0).toLocaleString()} USD.`,
      `Active Shipments: ${scopedOrders.filter((o) => ['vehicle_in_yard', 'export_docs_ready', 'shipment_booked', 'shipped'].includes(o.milestone)).length}.`,
    ];

    if (!isSalesRep) {
      lines.push(
        `Registered Buyers & Dealers: ${users.filter((u) => !u.archived && (u.role === 'customer' || u.role === 'dealer')).length}.`
      );
      lines.push(
        `Sourcing Requests: ${sourcingRequests.length} total (${sourcingRequests.filter((r) => r.status === 'new').length} new).`
      );
    }

    if (showFinanceContext) {
      const paidFinance = financeRecords
        .filter((r) => !r.archived && r.type !== 'expense' && (r.status === 'paid' || r.status === 'reconciled'))
        .reduce((acc, r) => acc + r.amountUsd, 0);
      const expenses = financeRecords
        .filter((r) => !r.archived && r.type === 'expense')
        .reduce((acc, r) => acc + r.amountUsd, 0);
      const overdue = financeRecords
        .filter((r) => !r.archived && r.status === 'overdue')
        .reduce((acc, r) => acc + r.amountUsd, 0);
      lines.push(
        `Finance Summary: Collected $${paidFinance.toLocaleString()} USD, Expenses $${expenses.toLocaleString()} USD, Overdue Receivables $${overdue.toLocaleString()} USD.`
      );
    }

    return lines.join('\n');
  };

  const handleSelectTool = (next: AiToolMode) => {
    setTool(next);
    setError('');
    if (next !== 'document_extract') {
      setAttachmentFile(null);
    }
    if (next === 'daily_report') {
      setPrompt(
        'Generate today’s executive Daily Business Report covering orders, pending quotations, shipping pipeline, and top 3 priorities.'
      );
    } else if (next === 'sales_followup') {
      const inq = scopedInquiries.find((i) => i.id === selectedInquiryId) || scopedInquiries[0];
      if (inq) {
        setPrompt(
          `Draft a professional email and short WhatsApp follow-up for ${inq.buyerName} (${inq.buyerCountry}) regarding ${inq.vehicleTitle} (${inq.vehicleStockCode}) shipping to ${inq.destinationPortName}. Their message was: "${inq.message}".`
        );
      } else {
        setPrompt(
          'Draft a professional follow-up email and WhatsApp message for a UK car dealer who requested a landed quotation to Southampton, UK.'
        );
      }
    } else if (next === 'document_extract') {
      setPrompt('Extract vehicle make, model, year, chassis code, auction grade, mileage, B/L number, vessel, and prices as clean JSON.');
    } else {
      setPrompt(
        isSalesRep
          ? 'Which of my open leads and quotations should I follow up on first today?'
          : 'What are our biggest immediate sales opportunities and operational risks based on today’s live pipeline?'
      );
    }
  };

  const handleFileUpload = (file: File | null) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError('File must be smaller than 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      setAttachmentFile({
        name: file.name,
        mimeType: file.type || 'application/pdf',
        base64,
      });
      setError('');
    };
    reader.readAsDataURL(file);
  };

  const handleRunAi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() && !attachmentFile) return;
    setLoading(true);
    setError('');
    setOutput('');
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        setError('Please sign in with your verified staff account to run the AI Assistant.');
        setLoading(false);
        return;
      }

      const res = await fetch('/api/admin/ai-assist', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          task: tool,
          prompt: prompt.trim(),
          contextSummary: tool === 'document_extract' ? '' : buildLiveSnapshot(),
          callerRole: role,
          callerUid: currentUser?.uid || '',
          dailyLimit,
          attachmentBase64: attachmentFile?.base64 || undefined,
          attachmentMimeType: attachmentFile?.mimeType || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        output?: string;
        error?: string;
        usageToday?: number;
      };
      if (typeof data.usageToday === 'number') {
        setUsageToday(data.usageToday);
      }
      if (!data.ok || !data.output) {
        setError(data.error || 'Could not generate AI response.');
      } else {
        setOutput(data.output);
        setHistory((prev) => [
          {
            id: `ai-${Date.now()}`,
            tool,
            prompt: prompt.trim(),
            output: data.output!,
            createdAt: new Date().toISOString(),
            fileName: attachmentFile?.name,
          },
          ...prev.slice(0, 14),
        ]);
      }
    } catch {
      setError('Network error while contacting the AI Assistant service.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!output) return;
    await navigator.clipboard.writeText(output);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadMarkdown = () => {
    if (!output) return;
    const blob = new Blob([output], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `auzio-ai-${tool}-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-[24px] font-bold text-[#111827] tracking-tight">AI Assistant</h2>
          <p className="text-[14px] text-[#6B7280] mt-0.5">
            Role-scoped business reports, sales follow-ups, and auction sheet / B/L extraction grounded strictly in live data.
          </p>
        </div>
        <div className="auzio-card px-4 py-2.5 flex items-center gap-3 text-[12px]">
          <span className="text-[#6B7280] font-medium">Daily Usage</span>
          <span className="font-bold text-[#111827] tabular-nums">
            {usageToday} / {dailyLimit}
          </span>
        </div>
      </div>

      {/* Mode Selector */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {(
          [
            {
              id: 'daily_report',
              title: 'Daily Business Report',
              desc: isSalesRep
                ? 'Summary of your leads, quotes & orders'
                : 'Summary of live sales, orders & shipments',
              icon: Sparkles,
            },
            {
              id: 'sales_followup',
              title: 'Sales Follow-Up Writer',
              desc: 'Email & WhatsApp follow-up drafts for active leads',
              icon: Mail,
            },
            {
              id: 'document_extract',
              title: 'Document Extractor',
              desc: 'Upload PDF/image or paste auction sheet & B/L text',
              icon: FileSearch,
            },
            {
              id: 'business_chat',
              title: 'Business Assistant',
              desc: 'Ask questions within your role’s live scope',
              icon: Bot,
            },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tool === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectTool(item.id)}
              className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0B1B33] text-white border-[#0B1B33]'
                  : 'bg-white text-[#111827] border-[#E5E7EB] hover:border-[#0B1B33]/40'
              }`}
            >
              <Icon className={`w-5 h-5 mb-2 ${active ? 'text-[#C8102E]' : 'text-[#0B1B33]'}`} />
              <div className="text-[14px] font-semibold">{item.title}</div>
              <div className={`text-[12px] mt-1 ${active ? 'text-slate-300' : 'text-[#6B7280]'}`}>
                {item.desc}
              </div>
            </button>
          );
        })}
      </div>

      {/* Prompt Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form onSubmit={handleRunAi} className="lg:col-span-5 auzio-card p-5 space-y-4">
          {tool === 'sales_followup' && scopedInquiries.length > 0 && (
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Pre-fill From Active Lead
              </label>
              <select
                value={selectedInquiryId}
                onChange={(e) => {
                  setSelectedInquiryId(e.target.value);
                  const inq = scopedInquiries.find((i) => i.id === e.target.value);
                  if (inq) {
                    setPrompt(
                      `Draft a professional email and short WhatsApp follow-up for ${inq.buyerName} (${inq.buyerCountry}) regarding ${inq.vehicleTitle} (${inq.vehicleStockCode}) shipping to ${inq.destinationPortName}. Their message was: "${inq.message}".`
                    );
                  }
                }}
                className="auzio-input w-full"
              >
                {scopedInquiries.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.trackingCode} — {i.buyerName} ({i.vehicleTitle})
                  </option>
                ))}
              </select>
            </div>
          )}

          {tool === 'document_extract' && (
            <div className="space-y-2">
              <label className="block text-[12px] font-semibold text-[#111827]">
                Upload Auction Sheet, B/L, or Invoice (PDF / Image, max 5 MB)
              </label>
              <label className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg border border-dashed border-[#D1D5DB] bg-[#F7F8FA] hover:bg-slate-100 text-[13px] font-medium text-[#111827] cursor-pointer">
                <Upload className="w-4 h-4 text-[#C8102E]" />
                <span>{attachmentFile ? attachmentFile.name : 'Choose PDF or Image file...'}</span>
                <input
                  type="file"
                  accept="application/pdf,image/*"
                  onChange={(e) => handleFileUpload(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </label>
              {attachmentFile && (
                <div className="flex items-center justify-between text-[12px] px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[#16A34A]">
                  <span className="truncate font-medium">Attached: {attachmentFile.name}</span>
                  <button
                    type="button"
                    onClick={() => setAttachmentFile(null)}
                    className="p-0.5 hover:text-[#DC2626] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-[12px] font-semibold text-[#111827] mb-1.5">
              {tool === 'document_extract'
                ? 'Extraction Instructions or Pasted Document Text'
                : 'Instruction / Business Question'}
            </label>
            <textarea
              rows={7}
              required={!attachmentFile}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                tool === 'document_extract'
                  ? 'Upload a PDF/image above or paste Japanese auction sheet / B/L / invoice text here...'
                  : 'Ask the AI assistant...'
              }
              className="auzio-input w-full min-h-[140px]"
            />
          </div>

          <button
            type="submit"
            disabled={loading || usageToday >= dailyLimit}
            className="auzio-btn-primary w-full"
          >
            <Send className="w-4 h-4" />
            <span>
              {usageToday >= dailyLimit
                ? 'Daily Limit Reached'
                : loading
                  ? 'Analyzing Live Data...'
                  : 'Run AI Assistant'}
            </span>
          </button>
        </form>

        {/* AI Output Panel */}
        <div className="lg:col-span-7 auzio-card p-5 flex flex-col">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#E5E7EB]">
            <div className="text-[16px] font-semibold text-[#111827]">Generated Output</div>
            {output && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="auzio-btn-secondary !h-8 !px-3 !text-[12px]"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadMarkdown}
                  className="auzio-btn-secondary !h-8 !px-3 !text-[12px]"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </button>
              </div>
            )}
          </div>

          <div className="flex-1 pt-4">
            {error && (
              <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-[13px] text-[#DC2626]">
                {error}
              </div>
            )}
            {!error && !output && !loading && (
              <div className="h-56 flex flex-col items-center justify-center text-center text-[13px] text-[#6B7280]">
                <Bot className="w-8 h-8 text-[#D1D5DB] mb-2" />
                <p>Select a workflow on the left and click &ldquo;Run AI Assistant&rdquo;.</p>
                <p className="text-[12px] mt-1">
                  Grounded strictly in your role-authorized live records — never invents numbers.
                </p>
              </div>
            )}
            {loading && (
              <div className="space-y-3 animate-pulse">
                <div className="h-4 bg-slate-200 rounded w-1/3" />
                <div className="h-3 bg-slate-200 rounded w-full" />
                <div className="h-3 bg-slate-200 rounded w-5/6" />
                <div className="h-3 bg-slate-200 rounded w-4/6" />
              </div>
            )}
            {output && (
              <div className="whitespace-pre-wrap text-[14px] text-[#111827] leading-relaxed max-h-[440px] overflow-y-auto pr-1">
                {output}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Session History */}
      {history.length > 0 && (
        <div className="auzio-card p-5 space-y-3">
          <div className="flex items-center gap-2 text-[16px] font-semibold text-[#111827]">
            <History className="w-4 h-4 text-[#0B1B33]" />
            <span>Recent AI Session History ({history.length})</span>
          </div>
          <div className="divide-y divide-[#E5E7EB]">
            {history.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTool(item.tool);
                  setPrompt(item.prompt);
                  setOutput(item.output);
                }}
                className="w-full text-left py-2.5 flex items-center justify-between gap-4 hover:bg-[#F7F8FA] px-2 rounded-lg cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-[#111827] truncate">
                    {item.fileName ? `[${item.fileName}] ` : ''}
                    {item.prompt}
                  </div>
                  <div className="text-[12px] text-[#6B7280] capitalize">
                    {item.tool.replace('_', ' ')}
                  </div>
                </div>
                <span className="text-[12px] text-[#6B7280] shrink-0 tabular-nums">
                  {formatDateTime(item.createdAt)}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
