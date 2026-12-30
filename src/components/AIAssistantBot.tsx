import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bot,
  Loader2,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { DateRangeFilter, NavSection } from '@/src/types/erp';
import { AllERPData } from '@/src/lib/dataService';
import { buildBusinessSummary, buildDriverReportRows } from '@/src/lib/accounting';
import { formatRangeLabel, getActiveRangeBounds } from '@/src/lib/format';

interface ActionTarget {
  label: string;
  section: NavSection;
  entityId?: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  primaryAction?: ActionTarget;
  suggestions?: ActionTarget[];
  retryQuestion?: string;
}

const VALID_SECTIONS = new Set<NavSection>([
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

const QUICK_PROMPTS = [
  'Driver ki salary kaha dikhegi?',
  'Pending customer payment kaha hai?',
  'Google Sheet sync kaise karu?',
  'Data permanent save hota hai?',
];

export function AIAssistantBot({
  data,
  currentSection,
  dateFilter,
  businessName,
  onNavigate,
}: {
  data: AllERPData;
  currentSection: NavSection;
  dateFilter: DateRangeFilter;
  businessName: string;
  onNavigate: (section: NavSection, entityId?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: `Namaste! Main ${businessName} ERP Assistant hu. Koi bhi screen, report, driver salary, pending payment ya setting na mile toh mujhse seedha puchho — main turant open kar dunga.`,
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [open]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading, open]);

  const erpContext = useMemo(() => {
    const { startDate, endDate } = getActiveRangeBounds(dateFilter);
    const label = formatRangeLabel(dateFilter);

    const summary = buildBusinessSummary(
      data.trips,
      data.payments,
      data.expenses,
      startDate,
      endDate,
    );

    const driverRows = buildDriverReportRows(
      data.drivers,
      data.trips,
      data.dutyRecords,
      startDate,
      endDate,
    );

    const daysInMonth = new Date(dateFilter.year, dateFilter.month, 0).getDate() || 30;
    const customerOutstandingMap = new Map<string, number>();
    for (const t of data.trips) {
      if (t.status === 'cancelled') continue;
      customerOutstandingMap.set(
        t.customerId,
        (customerOutstandingMap.get(t.customerId) || 0) + Math.max(0, t.remainingBalance || 0),
      );
    }

    return {
      currentSection,
      periodLabel: label,
      counts: {
        vehicles: data.vehicles.length,
        activeVehicles: data.vehicles.filter((v) => v.status === 'active').length,
        drivers: data.drivers.length,
        customers: data.customers.length,
        periodTrips: summary.totalTrips,
        allTrips: data.trips.length,
        payments: data.payments.length,
        expenses: data.expenses.length,
      },
      financials: {
        periodBillingINR: Math.round(summary.billedRevenue),
        periodReceivedINR: Math.round(summary.cashCollected),
        periodExpensesINR: Math.round(summary.totalOperatingExpenses),
        periodProfitINR: Math.round(summary.netOperatingProfit),
        periodOutstandingINR: Math.round(summary.outstandingAmount),
      },
      vehicles: data.vehicles.slice(0, 40).map((v) => ({
        id: v.id,
        regNumber: v.regNumber,
        model: v.model,
        status: v.status,
      })),
      drivers: data.drivers.slice(0, 40).map((d) => {
        const row = driverRows.find((r) => r.driverId === d.id);
        const wDays = row ? row.workingDays : 0;
        const mSalary = row ? row.monthlySalary : d.monthlySalary || 0;
        const prorated = mSalary > 0 ? Math.round((mSalary / daysInMonth) * wDays) : 0;
        return {
          id: d.id,
          fullName: d.fullName,
          workingDays: wDays,
          calculatedSalary: prorated,
        };
      }),
      customers: data.customers.slice(0, 40).map((c) => ({
        id: c.id,
        name: c.name,
        outstanding: Math.round(customerOutstandingMap.get(c.id) || 0),
      })),
    };
  }, [data, currentSection, dateFilter]);

  const askAssistant = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || loading) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: question,
    };

    const historyPayload = messages
      .filter((m) => m.id !== 'welcome' && m.role !== 'error')
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const resp = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question,
          history: historyPayload,
          context: erpContext,
        }),
      });

      const payload = (await resp.json().catch(() => ({}))) as {
        error?: string;
        reply?: string;
        targetSection?: string;
        targetEntityId?: string;
        targetLabel?: string;
        suggestions?: Array<{ label?: string; section?: string; entityId?: string }>;
      };

      if (!resp.ok) {
        throw new Error(payload.error || 'Could not get a reply from the AI assistant.');
      }

      const targetSec =
        payload.targetSection && VALID_SECTIONS.has(payload.targetSection as NavSection)
          ? (payload.targetSection as NavSection)
          : undefined;

      const primaryAction: ActionTarget | undefined = targetSec
        ? {
            section: targetSec,
            entityId: payload.targetEntityId || undefined,
            label: payload.targetLabel || `Open ${targetSec}`,
          }
        : undefined;

      const suggestions: ActionTarget[] = Array.isArray(payload.suggestions)
        ? payload.suggestions
            .filter(
              (s): s is { label: string; section: string; entityId?: string } =>
                Boolean(s?.section && VALID_SECTIONS.has(s.section as NavSection) && s?.label),
            )
            .map((s) => ({
              label: s.label,
              section: s.section as NavSection,
              entityId: s.entityId || undefined,
            }))
            .filter(
              (s) =>
                !primaryAction ||
                s.section !== primaryAction.section ||
                s.entityId !== primaryAction.entityId,
            )
        : [];

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: payload.reply || 'Main aapko sahi page par le ja sakta hu.',
          primaryAction,
          suggestions,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'error',
          text: err instanceof Error ? err.message : 'Network error. Please try again.',
          retryQuestion: question,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenTarget = (target: ActionTarget) => {
    onNavigate(target.section, target.entityId);
    if (window.innerWidth < 640) {
      setOpen(false);
    }
  };

  const handleClear = () => {
    setMessages([
      {
        id: 'welcome',
        role: 'assistant',
        text: `Namaste! Main ${businessName} ERP Assistant hu. Kisi bhi screen, driver salary, report, payment ya setting ka naam puchho.`,
      },
    ]);
  };

  return (
    <div className="fixed bottom-5 right-5 z-40 no-print flex flex-col items-end">
      {open && (
        <div
          className="mb-3 w-[360px] max-w-[calc(100vw-2rem)] h-[500px] max-h-[calc(100vh-6rem)] bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
          role="dialog"
          aria-label="ERP AI Assistant"
        >
          {/* Header */}
          <div className="px-4 py-3 bg-[#0F2942] text-white dark:bg-slate-900 dark:border-b dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-amber-400 text-slate-950 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold leading-tight truncate">AI ERP Assistant</p>
                <p className="text-[11px] text-slate-300 truncate">
                  Hindi · Hinglish · English guide
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleClear}
                title="Clear chat"
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                title="Close assistant"
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3 bg-slate-50/70 dark:bg-[#0B1120]">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                {msg.role === 'error' ? (
                  <div className="max-w-[90%] rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-2.5 text-xs text-red-700 dark:text-red-300 space-y-2">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{msg.text}</span>
                    </div>
                    {msg.retryQuestion && (
                      <button
                        type="button"
                        onClick={() => askAssistant(msg.retryQuestion!)}
                        className="inline-flex items-center gap-1 font-semibold underline cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Retry
                      </button>
                    )}
                  </div>
                ) : (
                  <div
                    className={`max-w-[88%] rounded-xl px-3 py-2 text-[13px] leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[#0F2942] text-white dark:bg-amber-500 dark:text-slate-950 font-medium'
                        : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    {msg.text}
                  </div>
                )}

                {msg.primaryAction && (
                  <button
                    type="button"
                    onClick={() => handleOpenTarget(msg.primaryAction!)}
                    className="mt-1.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F2942] hover:bg-[#173A5C] dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <span>{msg.primaryAction.label}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}

                {msg.suggestions && msg.suggestions.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5 max-w-[92%]">
                    {msg.suggestions.map((sug, idx) => (
                      <button
                        key={`${msg.id}_s_${idx}`}
                        type="button"
                        onClick={() => handleOpenTarget(sug)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-[#0F2942] dark:hover:border-amber-500 text-[11px] font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                      >
                        <span>{sug.label}</span>
                        <ArrowRight className="w-3 h-3 opacity-70" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div className="flex items-start">
                <div className="inline-flex items-center gap-2 rounded-xl px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-300">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Soch raha hu...</span>
                </div>
              </div>
            )}

            {messages.length === 1 && !loading && (
              <div className="pt-1 space-y-1.5">
                <p className="text-[11px] font-medium text-slate-400 uppercase tracking-wide">
                  Quick questions
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => askAssistant(q)}
                      className="text-left px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-[#0F2942] dark:hover:border-amber-500 text-xs text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              askAssistant(input);
            }}
            className="p-2.5 bg-white dark:bg-[#111827] border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 shrink-0"
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Puchho: driver salary kaha hai?..."
              maxLength={600}
              disabled={loading}
              className="flex-1 min-w-0 px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F2942]/30 dark:focus:ring-amber-500/40"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Send message"
              className="p-2 rounded-lg bg-[#0F2942] hover:bg-[#173A5C] dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 disabled:opacity-40 transition-colors cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}

      {/* Floating Toggle Button */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? 'Close AI Assistant' : 'Open AI Assistant'}
        className="h-12 px-4 rounded-full bg-[#0F2942] hover:bg-[#173A5C] dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 shadow-xl border border-white/15 flex items-center gap-2 font-medium text-sm transition-transform active:scale-95 cursor-pointer"
      >
        {open ? <X className="w-5 h-5" /> : <Bot className="w-5 h-5" />}
        <span className="hidden sm:inline">{open ? 'Close' : 'AI Help'}</span>
      </button>
    </div>
  );
}
