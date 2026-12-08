import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, RotateCcw, Send, Sparkles, X } from 'lucide-react';
import type { NavSection, ProductRecord } from '../types/commerce.ts';

interface AskMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  meta?: string;
}

interface AskWithAIDrawerProps {
  open: boolean;
  onClose: () => void;
  activeSection: NavSection;
  sectionLabel: string;
  selectedProduct: ProductRecord | null;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const SECTION_PROMPTS: Record<NavSection, string[]> = {
  dashboard: [
    'Summarize top catalog opportunities and immediate action items',
    'Which orders or helpdesk tickets need priority attention today?',
    'Audit inventory risks across my top selling SKUs',
  ],
  discovery: [
    'Suggest 5 evergreen high-margin niches to scan next',
    'How should I tune my min profit and margin thresholds?',
    'Spot seasonality risks in my current catalog categories',
  ],
  research: [
    'Analyze demand moat and differentiation angles for the active product',
    'Identify key buyer objections and return risks for this SKU',
    'Recommend competitive positioning against top marketplace sellers',
  ],
  suppliers: [
    'Compare supplier landed cost vs shipping speed tradeoffs',
    'Draft a bulk MOQ and unit-cost negotiation email for this supplier',
    'What backup supplier checks reduce stockout exposure?',
  ],
  marketplaces: [
    'Which marketplace yields the best net margin for the active product?',
    'List compliance and fee nuances across eBay, Amazon, and Etsy',
    'Pre-flight checklist before enabling direct marketplace publishing',
  ],
  inventory: [
    'Which SKUs are at risk of overselling and need restock?',
    'Recommend optimal safety buffer quantities per sales velocity',
    'Suggest channel price markup adjustments to protect margins',
  ],
  orders: [
    'Prioritize pending orders and multi-item packing checks',
    'Which carrier service is cheapest for 36 oz domestic parcels?',
    'How can I reduce fulfillment time and shipping cost leakage?',
  ],
  helpdesk: [
    'Summarize urgent open resolution cases and recommended actions',
    'Draft an empathetic reply for the escalated damaged-item case',
    'Suggest 3 support macro templates to speed up response SLA',
  ],
  automation: [
    'Improve my post-delivery feedback reminder copy for higher reviews',
    'Suggest 3 high-impact multi-channel automation rules to add',
    'How do I avoid feedback policy violations across eBay and Amazon?',
  ],
  listings: [
    'Write a high-CTR SEO title and 4 benefit-led bullets for this SKU',
    'Suggest trust-building warranty and return policy copy for HTML templates',
    'Pick 8 high-intent backend search keywords for this product',
  ],
  calculator: [
    'Audit my fee, ad spend, and break-even ROAS assumptions',
    'What selling price protects a 25% net margin if ad spend rises 5%?',
    'Where is the biggest cost-reduction lever on this SKU?',
  ],
  queue: [
    'Rank awaiting-review SKUs by risk-adjusted profit potential',
    'Which products in the queue are ready to approve vs reject?',
    'Audit missing specifications or compliance risks in the queue',
  ],
  'ai-hub': [
    'Recommend optimal AI model routing to balance cost and quality',
    'Compare fast lightweight models vs reasoning models for listings',
    'How can I keep monthly AI spend under budget while scaling?',
  ],
  analytics: [
    'Generate an executive summary of catalog margin and AI spend',
    'Which category shows the strongest risk-adjusted opportunity?',
    'Highlight operational bottlenecks across inventory and orders',
  ],
  integrations: [
    'Audit unconfigured connectors and required API credentials',
    'Explain how encrypted vault credentials stay isolated from client code',
    'Steps to safely connect eBay, Amazon SP-API, and Etsy',
  ],
  settings: [
    'Review workspace safety locks and daily discovery target settings',
    'Recommended global monthly AI budget for 50 daily SKUs',
    'Checklist before unlocking marketplace publishing in Settings',
  ],
};

export const AskWithAIDrawer: React.FC<AskWithAIDrawerProps> = ({
  open,
  onClose,
  activeSection,
  sectionLabel,
  selectedProduct,
  onNotify,
}) => {
  const [messages, setMessages] = useState<AskMessage[]>([]);
  const [input, setInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, asking]);

  if (!open) return null;

  const suggestions = SECTION_PROMPTS[activeSection] || SECTION_PROMPTS.dashboard;

  const sendQuestion = async (rawQuestion: string) => {
    const q = rawQuestion.trim();
    if (!q || asking) return;
    const userMsg: AskMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: q,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setAsking(true);

    try {
      const resp = await fetch('/api/ai/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          section: activeSection,
          question: q,
          selectedProductId: selectedProduct?.id || null,
          history: nextHistory.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = (await resp.json()) as {
        answer?: string;
        providerName?: string;
        modelId?: string;
        latencyMs?: number;
        error?: string;
      };
      if (!resp.ok || !data.answer) {
        throw new Error(data.error || 'Ask With AI could not respond');
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: data.answer!,
          meta: `${data.providerName || 'Gemini'} · ${data.modelId || 'gemini'} · ${data.latencyMs ?? 0}ms`,
        },
      ]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ask With AI failed', 'error');
    } finally {
      setAsking(false);
    }
  };

  const copyResponse = async (msg: AskMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      onNotify('Clipboard copy blocked', 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-labelledby="ask-ai-title">
      <div
        className="fixed inset-0 bg-slate-950/40"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
        {/* Drawer Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
              <h2 id="ask-ai-title" className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Ask With AI
              </h2>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Context: {sectionLabel}
              {selectedProduct ? ` · ${selectedProduct.sku}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                aria-label="Clear conversation"
                title="Clear conversation"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Ask With AI"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Messages & Page-Specific Quick Prompts */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.length === 0 ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/50">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  3Dsellers AI Copilot · {sectionLabel}
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Ask anything about your live catalog, stock sync, orders, buyer cases, margins, or listings. I automatically read the active page and selected SKU context.
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Suggested for {sectionLabel}
                </p>
                {suggestions.map((promptText, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => sendQuestion(promptText)}
                    className="w-full text-left rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-700 hover:border-teal-600 hover:bg-teal-50/40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-teal-500 dark:hover:bg-teal-950/30 transition-colors cursor-pointer"
                  >
                    {promptText}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-lg border p-3.5 text-xs leading-relaxed ${
                    m.role === 'user'
                      ? 'ml-6 border-teal-200 bg-teal-50/60 text-slate-900 dark:border-teal-900 dark:bg-teal-950/30 dark:text-slate-100'
                      : 'mr-2 border-slate-200 bg-white text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-semibold text-[11px] text-slate-500 dark:text-slate-400">
                      {m.role === 'user' ? 'You' : 'Ask With AI'}
                    </span>
                    {m.role === 'assistant' && (
                      <button
                        type="button"
                        onClick={() => copyResponse(m)}
                        aria-label="Copy response"
                        className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {copiedId === m.id ? (
                          <Check className="h-3 w-3 text-emerald-600" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </button>
                    )}
                  </div>
                  <p className="whitespace-pre-line">{m.content}</p>
                  {m.meta && (
                    <p className="mt-2 border-t border-slate-100 pt-1.5 font-mono text-[10px] text-slate-400 dark:border-slate-800">
                      {m.meta}
                    </p>
                  )}
                </div>
              ))}
              {asking && (
                <div className="mr-2 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  Analyzing {sectionLabel} context...
                </div>
              )}
            </div>
          )}
        </div>

        {/* Input Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendQuestion(input);
          }}
          className="border-t border-slate-200 p-4 dark:border-slate-800 space-y-2"
        >
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendQuestion(input);
                }
              }}
              placeholder={`Ask With AI about ${sectionLabel}...`}
              className="flex-1 resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={asking || !input.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              Ask
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
};
