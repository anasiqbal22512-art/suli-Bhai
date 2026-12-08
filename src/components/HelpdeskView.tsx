import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type { HelpdeskTicket } from '../types/commerce.ts';

interface HelpdeskViewProps {
  tickets: HelpdeskTicket[];
  onRefresh: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const QUICK_MACROS = [
  {
    label: 'Tracking Update',
    text: 'Hi! Your parcel has been dispatched and the carrier tracking scan is active. Please allow 24 hours for full transit checkpoints to populate.',
  },
  {
    label: 'Gift Packaging',
    text: 'Happy to help! We have flagged your order for discreet gift packaging with no pricing invoice inside the parcel.',
  },
  {
    label: 'Replacement Offer',
    text: 'We apologize for the transit damage. We can ship a complimentary replacement immediately at no extra cost—please confirm your shipping address.',
  },
];

export const HelpdeskView: React.FC<HelpdeskViewProps> = ({
  tickets,
  onRefresh,
  onNotify,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | HelpdeskTicket['status']>('all');
  const [activeId, setActiveId] = useState<string>(tickets[0]?.id || '');
  const [replyText, setReplyText] = useState('');
  const [draftingAi, setDraftingAi] = useState(false);
  const [sending, setSending] = useState(false);
  const [showNewTicket, setShowNewTicket] = useState(false);
  const [newBuyerName, setNewBuyerName] = useState('');
  const [newMarketplace, setNewMarketplace] = useState('ebay');
  const [newSubject, setNewSubject] = useState('');
  const [newMessage, setNewMessage] = useState('');

  const filteredTickets = useMemo(
    () => tickets.filter((t) => statusFilter === 'all' || t.status === statusFilter),
    [tickets, statusFilter]
  );

  const activeTicket =
    tickets.find((t) => t.id === activeId) || filteredTickets[0] || null;

  const sendReply = async () => {
    if (!activeTicket || !replyText.trim()) return;
    setSending(true);
    try {
      const resp = await fetch(`/api/helpdesk/${activeTicket.id}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: replyText, nextStatus: 'pending_buyer' }),
      });
      if (!resp.ok) throw new Error('Failed to send reply');
      setReplyText('');
      await onRefresh();
      onNotify(`Sent reply on ${activeTicket.ticketNumber}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Reply failed', 'error');
    } finally {
      setSending(false);
    }
  };

  const generateAiDraft = async () => {
    if (!activeTicket) return;
    setDraftingAi(true);
    try {
      const resp = await fetch(`/api/helpdesk/${activeTicket.id}/ai-draft`, {
        method: 'POST',
      });
      const data = (await resp.json()) as { draft?: string; source?: string };
      if (!resp.ok || !data.draft) throw new Error('Unable to draft reply');
      setReplyText(data.draft);
      onNotify(
        data.source === 'ai'
          ? 'Drafted response using Gemini AI'
          : 'Loaded structured support reply template'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Draft failed', 'error');
    } finally {
      setDraftingAi(false);
    }
  };

  const resolveCase = async (outcome: string) => {
    if (!activeTicket) return;
    try {
      const resp = await fetch(`/api/helpdesk/${activeTicket.id}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outcome }),
      });
      if (!resp.ok) throw new Error('Resolution update failed');
      await onRefresh();
      onNotify(`Closed case ${activeTicket.ticketNumber}: ${outcome}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Resolve failed', 'error');
    }
  };

  const createTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBuyerName.trim() || !newSubject.trim()) return;
    try {
      const resp = await fetch('/api/helpdesk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          buyerName: newBuyerName,
          marketplaceId: newMarketplace,
          marketplaceName:
            newMarketplace === 'amazon'
              ? 'Amazon SP-API'
              : newMarketplace === 'etsy'
                ? 'Etsy Shop'
                : 'eBay Global',
          subject: newSubject,
          initialMessage: newMessage || newSubject,
        }),
      });
      const data = (await resp.json()) as { ticket?: HelpdeskTicket; error?: string };
      if (!resp.ok || !data.ticket) throw new Error(data.error || 'Failed to create ticket');
      setShowNewTicket(false);
      setNewBuyerName('');
      setNewSubject('');
      setNewMessage('');
      setActiveId(data.ticket.id);
      await onRefresh();
      onNotify(`Created helpdesk ticket ${data.ticket.ticketNumber}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Create ticket failed', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          {(
            [
              ['all', 'All Tickets'],
              ['open', 'Open'],
              ['escalated', 'Resolution Cases'],
              ['pending_buyer', 'Pending Buyer'],
              ['resolved', 'Resolved'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === key
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowNewTicket((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Simulate Buyer Ticket
        </button>
      </div>

      {showNewTicket && (
        <form
          onSubmit={createTicket}
          className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-3"
        >
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            New Multichannel Buyer Inquiry
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="text"
              required
              placeholder="Buyer name"
              value={newBuyerName}
              onChange={(e) => setNewBuyerName(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <select
              value={newMarketplace}
              onChange={(e) => setNewMarketplace(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="ebay">eBay Global</option>
              <option value="amazon">Amazon SP-API</option>
              <option value="etsy">Etsy Shop</option>
            </select>
            <input
              type="text"
              required
              placeholder="Subject"
              value={newSubject}
              onChange={(e) => setNewSubject(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <textarea
            rows={2}
            placeholder="Buyer message..."
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewTicket(false)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
            >
              Create Ticket
            </button>
          </div>
        </form>
      )}

      {/* Split CRM Layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Ticket Queue */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
          {filteredTickets.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">No tickets match this filter.</p>
          ) : (
            filteredTickets.map((t) => {
              const selected = activeTicket?.id === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveId(t.id)}
                  className={`w-full text-left p-4 transition-colors cursor-pointer ${
                    selected
                      ? 'bg-teal-50/70 dark:bg-teal-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                      {t.ticketNumber} · {t.marketplaceName}
                    </span>
                    <span
                      className={
                        t.status === 'escalated'
                          ? 'font-medium text-rose-600 dark:text-rose-400'
                          : t.status === 'resolved'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                      }
                    >
                      {t.status.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="mt-1 text-xs font-semibold text-slate-900 dark:text-slate-100 line-clamp-1">
                    {t.subject}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {t.buyerName}
                    {t.orderNumber ? ` · Order ${t.orderNumber}` : ''}
                  </p>
                </button>
              );
            })
          )}
        </div>

        {/* Thread & Resolution Center */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
          {activeTicket ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
                <div>
                  <p className="text-xs text-slate-500 font-mono">
                    {activeTicket.ticketNumber} · {activeTicket.marketplaceName}
                    {activeTicket.orderNumber ? ` · ${activeTicket.orderNumber}` : ''}
                  </p>
                  <h2 className="mt-0.5 font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {activeTicket.subject}
                  </h2>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Buyer: {activeTicket.buyerName} (@{activeTicket.buyerHandle}) · Priority: {activeTicket.priority}
                  </p>
                </div>

                {activeTicket.status !== 'resolved' && (
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => resolveCase('Replacement Shipped')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                      Ship Replacement
                    </button>
                    <button
                      type="button"
                      onClick={() => resolveCase('Resolved with Buyer')}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 px-2.5 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-400 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Resolve Case
                    </button>
                  </div>
                )}
              </div>

              {/* Messages */}
              <div className="max-h-64 overflow-y-auto space-y-3 pr-1">
                {activeTicket.messages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-lg border p-3 text-xs ${
                      m.sender === 'seller'
                        ? 'border-teal-200 bg-teal-50/50 dark:border-teal-900 dark:bg-teal-950/30 ml-6'
                        : m.sender === 'system'
                          ? 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400'
                          : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 mr-6'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {m.authorName}
                      </span>
                      <span className="font-mono tabular-nums">
                        {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                      {m.body}
                    </p>
                  </div>
                ))}
              </div>

              {/* Macro Templates & Reply Box */}
              <div className="border-t border-slate-100 pt-3 dark:border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {QUICK_MACROS.map((macro) => (
                      <button
                        key={macro.label}
                        type="button"
                        onClick={() => setReplyText(macro.text)}
                        className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {macro.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={draftingAi}
                    onClick={generateAiDraft}
                    className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-medium text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    {draftingAi ? 'Drafting...' : 'AI Draft Reply'}
                  </button>
                </div>

                <textarea
                  rows={3}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={`Reply to ${activeTicket.buyerName} on ${activeTicket.marketplaceName}...`}
                  className="w-full rounded-lg border border-slate-300 bg-white p-3 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={sending || !replyText.trim()}
                    onClick={sendReply}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    {sending ? 'Sending...' : 'Send Channel Reply'}
                  </button>
                </div>
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-500">Select a ticket to view the conversation.</p>
          )}
        </div>
      </div>
    </div>
  );
};
