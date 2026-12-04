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
          <h2 className="auzio-h2 text-[#111827]">AI Assistant</h2>
          <p className="text-[14px] text-[#6B7280] mt-0.5">
            Role-scoped business reports, sales follow-ups, and auction sheet / B/L extraction grounded strictly in live data.
          </p>
        </div>
        <div className="auzio-card px-4 py-2.5 flex items-center gap-3 text-[13px]">
          <span className="text-[#6B7280] font-medium">Daily Usage</span>
          <span className="font-bold text-[#111827] tabular-nums">
            {usageToday} / {dailyLimit}
          </span>
        </div>
      </div>

      {/* Preset Prompt Chips */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            {
              id: 'daily_report',
              title: 'Daily Business Report',
              icon: Sparkles,
            },
            {
              id: 'sales_followup',
              title: 'Sales Follow-Up Writer',
              icon: Mail,
            },
            {
              id: 'document_extract',
              title: 'Document Extractor',
              icon: FileSearch,
            },
            {
              id: 'business_chat',
              title: 'Business Assistant',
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
              className={`inline-flex items-center gap-2 h-10 px-4 rounded-full border text-[13px] font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0B1B33] text-white border-[#0B1B33]'
                  : 'bg-white text-[#111827] border-[#E5E7EB] hover:border-[#0B1B33]'
              }`}
            >
              <Icon
                className={`w-4 h-4 ${active ? 'text-[#F87171]' : 'text-[#C8102E]'}`}
                strokeWidth={1.75}
              />
              <span>{item.title}</span>
            </button>
          );
        })}
      </div>

      {/* Clean Chat Workspace */}
      <div className="auzio-card overflow-hidden flex flex-col min-h-[520px]">
        {/* Chat Thread Header */}
        <div className="px-6 py-4 bg-[#F9FAFB] border-b border-[#E5E7EB] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#0B1B33] text-white flex items-center justify-center">
              <Bot className="w-4 h-4 text-[#F87171]" strokeWidth={1.75} />
            </div>
            <div>
              <div className="text-[14px] font-semibold text-[#111827]">
                Auzio Operations Assistant
              </div>
              <div className="text-[12px] text-[#6B7280]">
                Grounded strictly in your role-authorized live records
              </div>
            </div>
          </div>
          {output && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="auzio-btn-admin auzio-btn-secondary h-9 px-3 text-[12px]"
              >
                {copied ? (
                  <Check className="w-4 h-4 text-[#16A34A]" strokeWidth={1.75} />
                ) : (
                  <Copy className="w-4 h-4" strokeWidth={1.75} />
                )}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadMarkdown}
                className="auzio-btn-admin auzio-btn-secondary h-9 px-3 text-[12px]"
              >
                <Download className="w-4 h-4" strokeWidth={1.75} />
                <span>Download</span>
              </button>
            </div>
          )}
        </div>

        {/* Conversation Area */}
        <div className="flex-1 p-6 space-y-5 overflow-y-auto max-h-[440px] bg-[#F7F8FA]/50">
          {error && (
            <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[13px] text-[#DC2626]">
              {error}
            </div>
          )}

          {!error && !output && !loading && (
            <div className="h-56 flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-2">
              <div className="w-12 h-12 rounded-xl bg-[#0B1B33] text-white flex items-center justify-center mb-1">
                <Bot className="w-5 h-5 text-[#F87171]" strokeWidth={1.75} />
              </div>
              <div className="auzio-h3 text-[#111827]">Ready to assist your workflow</div>
              <p className="text-[13px] text-[#6B7280]">
                Pick a preset chip above or type a question below. All answers are grounded in
                live Firestore data for your role.
              </p>
            </div>
          )}

          {(loading || output) && prompt.trim() && (
            <div className="flex justify-end">
              <div className="max-w-2xl rounded-2xl rounded-tr-sm bg-[#0B1B33] text-white px-4 py-3 text-[14px] leading-relaxed">
                {attachmentFile && (
                  <div className="text-[12px] text-[#CBD5E1] mb-1.5 font-medium">
                    Attachment: {attachmentFile.name}
                  </div>
                )}
                <div className="whitespace-pre-wrap">{prompt}</div>
              </div>
            </div>
          )}

          {loading && (
            <div className="max-w-2xl rounded-2xl rounded-tl-sm bg-white border border-[#E5E7EB] p-5 space-y-3">
              <div className="h-4 w-1/3 rounded auzio-shimmer" />
              <div className="h-3 w-full rounded auzio-shimmer" />
              <div className="h-3 w-5/6 rounded auzio-shimmer" />
              <div className="h-3 w-4/6 rounded auzio-shimmer" />
            </div>
          )}

          {output && (
            <div className="flex justify-start">
              <div className="max-w-3xl rounded-2xl rounded-tl-sm bg-white border border-[#E5E7EB] px-5 py-4 text-[14px] text-[#111827] leading-relaxed whitespace-pre-wrap shadow-xs">
                {output}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Prompt Composer */}
        <form onSubmit={handleRunAi} className="p-4 sm:p-5 bg-white border-t border-[#E5E7EB] space-y-3">
          {tool === 'sales_followup' && scopedInquiries.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-[12px] font-semibold text-[#6B7280] shrink-0">
                Pre-fill lead:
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
                className="auzio-input h-9 flex-1 max-w-md text-[13px]"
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
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 px-3.5 h-9 rounded-lg border border-dashed border-[#D1D5DB] bg-[#F7F8FA] hover:bg-[#F3F4F6] text-[13px] font-medium text-[#111827] cursor-pointer">
                <Upload className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
                <span>{attachmentFile ? attachmentFile.name : 'Attach Auction Sheet / B/L (PDF or Image, max 5 MB)'}</span>
                <input
                  type="file"
                  accept="application/pdf,image/*"
                  onChange={(e) => handleFileUpload(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </label>
              {attachmentFile && (
                <button
                  type="button"
                  onClick={() => setAttachmentFile(null)}
                  className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#DC2626] hover:underline cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                  Remove
                </button>
              )}
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
            <textarea
              rows={2}
              required={!attachmentFile}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                tool === 'document_extract'
                  ? 'Upload a PDF/image above or paste Japanese auction sheet / B/L / invoice text here...'
                  : 'Ask the AI assistant about live orders, leads, inventory, or shipments...'
              }
              className="auzio-input h-auto py-2.5 flex-1 min-h-[56px]"
            />
            <button
              type="submit"
              disabled={loading || usageToday >= dailyLimit}
              className="auzio-btn-admin auzio-btn-primary shrink-0 h-11"
            >
              <Send className="w-4 h-4" strokeWidth={1.75} />
              <span>
                {usageToday >= dailyLimit
                  ? 'Daily Limit Reached'
                  : loading
                    ? 'Analyzing...'
                    : 'Send'}
              </span>
            </button>
          </div>
        </form>
      </div>

      {/* Session History */}
      {history.length > 0 && (
        <div className="auzio-card p-5 space-y-3">
          <div className="flex items-center gap-2 auzio-h3 text-[#111827]">
            <History className="w-4 h-4 text-[#0B1B33]" strokeWidth={1.75} />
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
