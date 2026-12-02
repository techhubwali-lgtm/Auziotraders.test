import { GoogleGenAI } from '@google/genai';

export type AdminAiTaskType =
  | 'daily_report'
  | 'sales_followup'
  | 'document_extract'
  | 'business_chat';

export interface AdminAiRequest {
  task: AdminAiTaskType;
  prompt: string;
  contextSummary?: string;
  callerRole?: string;
  callerUid?: string;
  dailyLimit?: number;
  attachmentBase64?: string;
  attachmentMimeType?: string;
}

export interface AdminAiResponse {
  ok: boolean;
  output?: string;
  extractedFields?: Record<string, string>;
  model?: string;
  generatedAt: string;
  usageToday?: number;
  dailyLimit?: number;
  error?: string;
}

const DAILY_USAGE_TRACKER = new Map<string, { dateKey: string; count: number }>();

function getTodayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getAiUsageToday(uid: string): number {
  const rec = DAILY_USAGE_TRACKER.get(uid);
  if (!rec || rec.dateKey !== getTodayKey()) return 0;
  return rec.count;
}

function incrementAiUsage(uid: string): number {
  const today = getTodayKey();
  const rec = DAILY_USAGE_TRACKER.get(uid);
  const nextCount = rec && rec.dateKey === today ? rec.count + 1 : 1;
  DAILY_USAGE_TRACKER.set(uid, { dateKey: today, count: nextCount });
  return nextCount;
}

const RESTRICTED_TOPICS_BY_ROLE: Record<string, RegExp[]> = {
  sales: [
    /\bsalar(y|ies)\b/i,
    /\bpayroll\b/i,
    /\bcnic\b/i,
    /\bcompany\s+profit\b/i,
    /\bnet\s+margin\b/i,
    /\bcost\s+price\b/i,
    /\bbank\s+balance\b/i,
    /\bother\s+reps?\b/i,
    /\ball\s+employees?\b/i,
  ],
  team_lead: [/\bsalar(y|ies)\b/i, /\bpayroll\b/i, /\bcnic\b/i, /\bcompany\s+profit\b/i],
  operations: [/\bsalar(y|ies)\b/i, /\bpayroll\b/i, /\bcnic\b/i, /\bcompany\s+profit\b/i],
  marketing: [/\bsalar(y|ies)\b/i, /\bpayroll\b/i, /\bcnic\b/i, /\bcompany\s+profit\b/i, /\bcustomer\s+balance\b/i],
  accounts: [/\bcnic\b/i],
  manager: [/\bsalar(y|ies)\b/i, /\bpayroll\b/i, /\bcnic\b/i],
};

function checkRoleTopicGuard(role: string, prompt: string): string | null {
  const normalizedRole = (role || 'sales').toLowerCase();
  if (normalizedRole === 'owner' || normalizedRole === 'admin' || normalizedRole === 'sub_admin') {
    return null;
  }
  const rules = RESTRICTED_TOPICS_BY_ROLE[normalizedRole] || [];
  for (const regex of rules) {
    if (regex.test(prompt)) {
      return `Access restricted: Your role (${normalizedRole}) is not permitted to query confidential HR salary, cost price, or company-wide financial records. I can only answer questions within your authorized workspace data.`;
    }
  }
  return null;
}

const SYSTEM_PROMPTS: Record<AdminAiTaskType, string> = {
  daily_report:
    'You are the Operations & Business Analyst for Auzio Traders (Japanese used vehicle exporter serving UK and international dealers). Using ONLY the live business figures supplied in the prompt, write a concise, structured Daily Business Report with sections: Key Metrics Today, Orders & UK Arrivals, Receivables & Follow-Ups, and Top 3 Recommended Actions. Strictly respect the user role scope. NEVER invent numbers, names, or records not present in the supplied data. If a metric is 0 or missing, state it honestly.',
  sales_followup:
    'You are an international automotive export sales specialist at Auzio Traders. Draft a clear, polite customer follow-up (Email version + concise WhatsApp version) grounded strictly in the provided lead/quote/order details. Never fabricate prices, vessel schedules, or vehicle specifications.',
  document_extract:
    'You are a Japanese vehicle export documentation specialist (Auction Sheets, Bills of Lading, Export Certificates, Commercial Invoices). Extract all visible structured fields into clean markdown bullets AND end with a fenced JSON block labeled ```json containing keys: make, model, year, chassisCode, lotNumber, auctionHouse, exteriorGrade, mileageKm, vesselName, blNumber, containerNumber, portOfDischarge, declaredValue. Mark missing fields as "" in JSON and "Not specified" in bullets. Never guess or fabricate illegible numbers.',
  business_chat:
    'You are the internal Business Assistant for Auzio Traders. Answer operational, sales, logistics, finance, or HR questions strictly within the caller role permissions and strictly grounded in the live workspace snapshot provided. If asked for information outside the provided snapshot or outside the caller role, politely refuse and explain why. Never invent data. When referencing records, include their exact code (e.g. AUZ-ORD-..., AUZ-JP-..., AUZ-QT-...).',
};

let cachedClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export async function runAdminAiAssistant(input: AdminAiRequest): Promise<AdminAiResponse> {
  const generatedAt = new Date().toISOString();
  const callerRole = (input.callerRole || 'sales').toLowerCase();
  const callerUid = (input.callerUid || 'anonymous').slice(0, 80);
  const dailyLimit = Math.max(1, Math.min(200, Math.round(Number(input.dailyLimit) || 25)));
  const currentUsage = getAiUsageToday(callerUid);

  if (currentUsage >= dailyLimit) {
    return {
      ok: false,
      generatedAt,
      usageToday: currentUsage,
      dailyLimit,
      error: `Daily AI usage limit reached (${currentUsage}/${dailyLimit} requests today). Limit resets at midnight UTC or can be adjusted by the Owner in Settings.`,
    };
  }

  const client = getGeminiClient();
  if (!client) {
    return {
      ok: false,
      generatedAt,
      usageToday: currentUsage,
      dailyLimit,
      error:
        'AI Assistant is not configured on the server. Ensure GEMINI_API_KEY is configured in server environment secrets.',
    };
  }

  const task: AdminAiTaskType =
    input.task && input.task in SYSTEM_PROMPTS ? input.task : 'business_chat';
  const promptText = (input.prompt || '').trim().slice(0, 6000);
  const contextText = (input.contextSummary || '').trim().slice(0, 12000);

  if (!promptText && !input.attachmentBase64) {
    return {
      ok: false,
      generatedAt,
      usageToday: currentUsage,
      dailyLimit,
      error: 'Please enter a prompt or upload a document to analyze.',
    };
  }

  // Enforce strict role-based guardrail before calling model
  const refusal = checkRoleTopicGuard(callerRole, promptText);
  if (refusal) {
    return {
      ok: true,
      output: refusal,
      model: 'rbac-guard',
      generatedAt,
      usageToday: currentUsage,
      dailyLimit,
    };
  }

  const combinedText = contextText
    ? `CALLER ROLE: ${callerRole.toUpperCase()}\nAUTHORIZED LIVE DATA SNAPSHOT (USE ONLY THESE REAL RECORDS):\n${contextText}\n\nUSER REQUEST:\n${promptText || 'Extract all fields from the attached export document.'}`
    : `CALLER ROLE: ${callerRole.toUpperCase()}\n\nUSER REQUEST:\n${promptText || 'Extract all fields from the attached export document.'}`;

  const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [
    { text: combinedText },
  ];

  if (input.attachmentBase64 && input.attachmentMimeType) {
    const cleanBase64 = input.attachmentBase64.replace(/^data:[^;]+;base64,/, '');
    if (cleanBase64.length > 0 && cleanBase64.length < 6_000_000) {
      parts.push({
        inlineData: {
          mimeType: input.attachmentMimeType,
          data: cleanBase64,
        },
      });
    }
  }

  try {
    const model = 'gemini-4-hydrogen';
    const response = await client.models.generateContent({
      model,
      contents: [{ role: 'user', parts }],
      config: {
        systemInstruction: `${SYSTEM_PROMPTS[task]} Caller role is "${callerRole}". Strictly refuse any request asking for data outside their role or outside the supplied snapshot.`,
      },
    });

    const text = (response.text || '').trim();
    if (!text) {
      return {
        ok: false,
        generatedAt,
        usageToday: currentUsage,
        dailyLimit,
        error: 'The AI model returned an empty response. Please try refining your request.',
      };
    }

    const updatedUsage = incrementAiUsage(callerUid);

    let extractedFields: Record<string, string> | undefined;
    if (task === 'document_extract') {
      const jsonMatch = text.match(/```json\s*([\s\S]*?)```/i);
      if (jsonMatch?.[1]) {
        try {
          const parsed = JSON.parse(jsonMatch[1]) as Record<string, unknown>;
          extractedFields = Object.fromEntries(
            Object.entries(parsed).map(([k, v]) => [k, String(v ?? '')])
          );
        } catch {
          // ignore parse error
        }
      }
    }

    return {
      ok: true,
      output: text,
      extractedFields,
      model,
      generatedAt,
      usageToday: updatedUsage,
      dailyLimit,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Unexpected AI service error.';
    let friendly = rawMsg;
    if (
      rawMsg.includes('PERMISSION_DENIED') ||
      rawMsg.includes('API_KEY_INVALID') ||
      rawMsg.includes('403')
    ) {
      friendly = 'AI API key permission error. Please check GEMINI_API_KEY in server secrets.';
    } else if (rawMsg.includes('RESOURCE_EXHAUSTED') || rawMsg.includes('429')) {
      friendly = 'AI rate limit reached. Please wait a moment and try again.';
    }
    return {
      ok: false,
      generatedAt,
      usageToday: currentUsage,
      dailyLimit,
      error: friendly,
    };
  }
}
