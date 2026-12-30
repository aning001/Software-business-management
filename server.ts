import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const VALID_SECTIONS = new Set([
  'dashboard',
  'vehicles',
  'drivers',
  'customers',
  'trips',
  'payments',
  'expenses',
  'reports',
  'workspace',
  'settings',
]);

const SECTION_LABELS: Record<string, string> = {
  dashboard: 'Dashboard',
  vehicles: 'Vehicles',
  drivers: 'Drivers',
  customers: 'Customers',
  trips: 'Trips / Bookings',
  payments: 'Payments',
  expenses: 'Vehicle Expenses',
  reports: 'Monthly Reports',
  workspace: 'Google Docs & Sheets',
  settings: 'Business Settings',
};

const SYSTEM_INSTRUCTION = `You are the built-in AI Navigation & Help Assistant for TRIPURARI TRAVELS ERP, a commercial transport fleet management and accounting web application (INR ₹, DD-MM-YYYY).

Your primary job is to help the Admin quickly find any screen, feature, setting, or specific record (vehicle, driver, customer), and answer quick questions strictly using the live ERP summary provided in the prompt.

Reply style:
- Always reply in the same language the user writes in (Hinglish, Hindi, or English).
- Keep replies concise, friendly, and practical (max 3 short sentences).
- When pointing to a screen or profile, always populate targetSection (and targetEntityId only if it exactly matches an ID in the provided ERP context) plus a short targetLabel like "Open Drivers" or "Open Vehicle Profile".
- Never invent numbers, names, IDs, trips, or balances that are not present in the provided ERP context. If asked for something not in the summary, guide the user to the right screen.

ERP screens & exact features:
- "dashboard": Overview KPI cards (Trip Billing, Amount Received, Outstanding, Total Expenses, Operating Profit), Vehicle/Driver/Trip counts, charts, vehicle-wise summary. Every KPI card and vehicle row is clickable to open detailed popups (including driver working days & prorated salary view, customer pending dues, trip breakdown). Also has "Load Demo Data" when empty.
- "vehicles": Vehicle list, add/edit vehicle, individual Vehicle Profile (with Back button), driver assignment history, insurance/fitness/permit expiry tracking, monthly vehicle revenue/fuel/maintenance/profit.
- "drivers": Driver list, add/edit driver, individual Driver Profile (with Back button), license expiry, unique working days count, manual duty/attendance entries, and monthly prorated salary calculation by driver name.
- "customers": Customer list, add/edit customer, individual Customer Profile (with Back button), total billed, total received, remaining outstanding balance, trip & payment ledger.
- "trips": Trips / Bookings log, add/edit daily trip, pickup/drop, km tracking, customer billing, driver & vehicle selection, save Trip Invoice directly to Google Docs.
- "payments": Customer payment collections, record received amount, payment mode (Cash/UPI/Bank/Cheque), duplicate entry warning, pending dues tracking, save Payment Receipt directly to Google Docs.
- "expenses": Vehicle expenses (CNG, Petrol, Diesel, Maintenance, Service, Tyre, Insurance, Permit, Fitness, Toll, Parking) and general business expenses.
- "reports": Monthly & yearly financial P&L reports, custom date range filter, vehicle-wise & driver-wise report export to PDF and Excel, save Monthly Report to Google Docs, sync Master Google Sheet.
- "workspace": Google Drive, Google Docs & Google Sheets integration — connect Google account, create ERP folders, sync 9-tab Master Google Sheet, toggle Auto-Sync on every save, link an existing Sheet/Doc URL, view saved Drive files, real-business go-live checklist.
- "settings": Business Settings & Security — business name, tagline, logo, GST, phone, email, financial year, invoice prefix, admin details, JSON backup download & restore, Load Demo Data or Remove All Demo Data, and Audit Logs.

Important persistence facts (use whenever user asks about saving, closing Chrome, restarting laptop, or demo reset):
- Every record saved by the Admin is stored permanently in Google Firebase Firestore (cloud database), NOT temporary browser storage.
- Closing Chrome, reopening the link later, or restarting the laptop keeps all previous data intact — it does NOT reset to demo data.
- Data remains permanently saved until the Admin manually deletes it. Sample demo records only appear if the Admin clicks "Load Demo Data".
- Tip: Also remind about the Back button in the top header bar and Ctrl+K global search when helpful.`;

interface IncomingContext {
  currentSection?: string;
  periodLabel?: string;
  counts?: Record<string, number>;
  financials?: Record<string, number>;
  vehicles?: Array<{ id: string; regNumber: string; model?: string; status?: string }>;
  drivers?: Array<{ id: string; fullName: string; workingDays?: number; calculatedSalary?: number }>;
  customers?: Array<{ id: string; name: string; outstanding?: number }>;
}

interface AssistantSuggestion {
  label: string;
  section: string;
  entityId?: string;
}

function sanitizeEntityId(
  section: string | undefined,
  entityId: unknown,
  context: IncomingContext | undefined,
): string | undefined {
  if (typeof entityId !== 'string' || !entityId.trim() || !context) return undefined;
  const id = entityId.trim();
  if (section === 'vehicles' && context.vehicles?.some((v) => v.id === id)) return id;
  if (section === 'drivers' && context.drivers?.some((d) => d.id === id)) return id;
  if (section === 'customers' && context.customers?.some((c) => c.id === id)) return id;
  return undefined;
}

function buildCompactContext(raw: unknown): IncomingContext {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;

  const safeNumRecord = (val: unknown): Record<string, number> => {
    const out: Record<string, number> = {};
    if (!val || typeof val !== 'object') return out;
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v)) out[k.slice(0, 32)] = v;
    }
    return out;
  };

  const vehicles = Array.isArray(obj.vehicles)
    ? obj.vehicles.slice(0, 40).map((v) => {
        const item = v as Record<string, unknown>;
        return {
          id: String(item.id || '').slice(0, 80),
          regNumber: String(item.regNumber || '').slice(0, 40),
          model: String(item.model || '').slice(0, 60),
          status: String(item.status || '').slice(0, 30),
        };
      }).filter((v) => v.id && v.regNumber)
    : [];

  const drivers = Array.isArray(obj.drivers)
    ? obj.drivers.slice(0, 40).map((d) => {
        const item = d as Record<string, unknown>;
        return {
          id: String(item.id || '').slice(0, 80),
          fullName: String(item.fullName || '').slice(0, 80),
          workingDays: typeof item.workingDays === 'number' ? item.workingDays : undefined,
          calculatedSalary: typeof item.calculatedSalary === 'number' ? item.calculatedSalary : undefined,
        };
      }).filter((d) => d.id && d.fullName)
    : [];

  const customers = Array.isArray(obj.customers)
    ? obj.customers.slice(0, 40).map((c) => {
        const item = c as Record<string, unknown>;
        return {
          id: String(item.id || '').slice(0, 80),
          name: String(item.name || '').slice(0, 80),
          outstanding: typeof item.outstanding === 'number' ? item.outstanding : undefined,
        };
      }).filter((c) => c.id && c.name)
    : [];

  return {
    currentSection:
      typeof obj.currentSection === 'string' && VALID_SECTIONS.has(obj.currentSection)
        ? obj.currentSection
        : 'dashboard',
    periodLabel: typeof obj.periodLabel === 'string' ? obj.periodLabel.slice(0, 60) : '',
    counts: safeNumRecord(obj.counts),
    financials: safeNumRecord(obj.financials),
    vehicles,
    drivers,
    customers,
  };
}

function getApiErrorPayload(err: unknown): { status: number; message: string } {
  const e = err as { status?: number; message?: string; code?: number };
  const rawMsg = typeof e?.message === 'string' ? e.message : 'Unable to reach AI assistant.';
  const status = typeof e?.status === 'number' ? e.status : 500;

  if (rawMsg.includes('API_KEY_INVALID') || rawMsg.includes('PERMISSION_DENIED') || status === 403) {
    return {
      status: 403,
      message: 'Please check your Gemini API key in Settings > Secrets and try again.',
    };
  }
  if (rawMsg.includes('RESOURCE_EXHAUSTED') || status === 429) {
    return {
      status: 429,
      message: 'AI assistant quota reached right now. Please wait a moment and try again, or check Settings > Secrets.',
    };
  }
  if (status >= 400 && status < 500) {
    return { status, message: rawMsg };
  }
  return { status: 502, message: 'AI assistant service encountered an error. Please try again.' };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.post('/api/assistant', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'AI assistant is not configured yet. Please check your API key in Settings > Secrets.',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const question = typeof body.question === 'string' ? body.question.trim() : '';
    if (!question) {
      res.status(400).json({ error: 'Please type a question.' });
      return;
    }
    if (question.length > 600) {
      res.status(400).json({ error: 'Please keep your question under 600 characters.' });
      return;
    }

    const context = buildCompactContext(body.context);

    const historyLines = Array.isArray(body.history)
      ? body.history
          .slice(-6)
          .map((item) => {
            if (!item || typeof item !== 'object') return '';
            const h = item as Record<string, unknown>;
            const role = h.role === 'assistant' ? 'Assistant' : 'User';
            const text = typeof h.text === 'string' ? h.text.trim().slice(0, 300) : '';
            return text ? `${role}: ${text}` : '';
          })
          .filter(Boolean)
      : [];

    const userPrompt = [
      'LIVE ERP SNAPSHOT (JSON):',
      JSON.stringify(context),
      historyLines.length ? `\nRECENT CONVERSATION:\n${historyLines.join('\n')}` : '',
      `\nUSER QUESTION: ${question}`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: userPrompt,
        system_instruction: SYSTEM_INSTRUCTION,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              reply: {
                type: 'string',
                description:
                  'Helpful, concise answer in the same language as the user (Hinglish, Hindi, or English). Max 3 short sentences.',
              },
              targetSection: {
                type: 'string',
                description:
                  'Optional screen id: dashboard, vehicles, drivers, customers, trips, payments, expenses, reports, workspace, or settings.',
              },
              targetEntityId: {
                type: 'string',
                description:
                  'Optional exact id from the ERP snapshot vehicles, drivers, or customers list.',
              },
              targetLabel: {
                type: 'string',
                description: 'Short button label like "Open Drivers" or "Open Rajesh Kumar".',
              },
              suggestions: {
                type: 'array',
                description: 'Up to 3 helpful navigation shortcut buttons.',
                items: {
                  type: 'object',
                  properties: {
                    label: { type: 'string' },
                    section: { type: 'string' },
                    entityId: { type: 'string' },
                  },
                  required: ['label', 'section'],
                },
              },
            },
            required: ['reply'],
          },
        },
      });

      const rawText = (interaction.output_text || '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'Received an empty response from the AI assistant. Please try again.' });
        return;
      }

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        res.json({ reply: rawText, suggestions: [] });
        return;
      }

      const reply =
        typeof parsed.reply === 'string' && parsed.reply.trim()
          ? parsed.reply.trim()
          : 'Main aapko sahi screen par le ja sakta hu.';

      const rawTargetSection =
        typeof parsed.targetSection === 'string' ? parsed.targetSection.trim().toLowerCase() : '';
      const targetSection = VALID_SECTIONS.has(rawTargetSection) ? rawTargetSection : undefined;
      const targetEntityId = targetSection
        ? sanitizeEntityId(targetSection, parsed.targetEntityId, context)
        : undefined;
      const targetLabel = targetSection
        ? typeof parsed.targetLabel === 'string' && parsed.targetLabel.trim()
          ? parsed.targetLabel.trim().slice(0, 60)
          : `Open ${SECTION_LABELS[targetSection]}`
        : undefined;

      const suggestions: AssistantSuggestion[] = [];
      if (Array.isArray(parsed.suggestions)) {
        for (const s of parsed.suggestions.slice(0, 3)) {
          if (!s || typeof s !== 'object') continue;
          const item = s as Record<string, unknown>;
          const sec = typeof item.section === 'string' ? item.section.trim().toLowerCase() : '';
          if (!VALID_SECTIONS.has(sec)) continue;
          const label =
            typeof item.label === 'string' && item.label.trim()
              ? item.label.trim().slice(0, 50)
              : `Open ${SECTION_LABELS[sec]}`;
          const entityId = sanitizeEntityId(sec, item.entityId, context);
          suggestions.push(entityId ? { label, section: sec, entityId } : { label, section: sec });
        }
      }

      res.json({
        reply,
        targetSection,
        targetEntityId,
        targetLabel,
        suggestions,
      });
    } catch (err) {
      console.error('AI assistant error:', err);
      const payload = getApiErrorPayload(err);
      res.status(payload.status).json({ error: payload.message });
    }
  });

  const distDir = path.resolve(__dirname, 'dist');
  const distIndex = path.join(distDir, 'index.html');

  if (isProduction && fs.existsSync(distIndex)) {
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found' });
        return;
      }
      res.sendFile(distIndex);
    });
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Tripurari Travels ERP server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
