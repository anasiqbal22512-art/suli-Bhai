import React, { useState } from 'react';
import { Play, Plus, Save, Star, Zap } from 'lucide-react';
import type {
  AutomationRule,
  FeedbackCampaign,
  FeedbackLog,
} from '../types/commerce.ts';

interface FeedbackAutomationViewProps {
  campaigns: FeedbackCampaign[];
  logs: FeedbackLog[];
  rules: AutomationRule[];
  onRefresh: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export const FeedbackAutomationView: React.FC<FeedbackAutomationViewProps> = ({
  campaigns,
  logs,
  rules,
  onRefresh,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<'feedback' | 'rules'>('feedback');
  const [selectedCampId, setSelectedCampId] = useState(campaigns[0]?.id || '');
  const activeCamp = campaigns.find((c) => c.id === selectedCampId) || campaigns[0] || null;

  const [delayDays, setDelayDays] = useState<number>(activeCamp?.delayDaysAfterDelivery ?? 3);
  const [excludeDisputes, setExcludeDisputes] = useState<boolean>(
    activeCamp?.excludeDisputedOrders ?? true
  );
  const [subjectTpl, setSubjectTpl] = useState(activeCamp?.subjectTemplate ?? '');
  const [messageTpl, setMessageTpl] = useState(activeCamp?.messageTemplate ?? '');
  const [busy, setBusy] = useState(false);

  // New Automation Rule form
  const [showNewRule, setShowNewRule] = useState(false);
  const [ruleName, setRuleName] = useState('');
  const [ruleTrigger, setRuleTrigger] = useState<AutomationRule['triggerEvent']>('order_placed');
  const [ruleCondition, setRuleCondition] = useState('');
  const [ruleAction, setRuleAction] = useState('');

  const selectCampaign = (c: FeedbackCampaign) => {
    setSelectedCampId(c.id);
    setDelayDays(c.delayDaysAfterDelivery);
    setExcludeDisputes(c.excludeDisputedOrders);
    setSubjectTpl(c.subjectTemplate);
    setMessageTpl(c.messageTemplate);
  };

  const toggleCampaign = async (c: FeedbackCampaign) => {
    try {
      const resp = await fetch(`/api/feedback/campaigns/${c.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !c.enabled }),
      });
      if (!resp.ok) throw new Error('Update failed');
      await onRefresh();
      onNotify(`${!c.enabled ? 'Enabled' : 'Paused'} ${c.name}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed', 'error');
    }
  };

  const saveCampaign = async () => {
    if (!activeCamp) return;
    setBusy(true);
    try {
      const resp = await fetch(`/api/feedback/campaigns/${activeCamp.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          delayDaysAfterDelivery: delayDays,
          excludeDisputedOrders: excludeDisputes,
          subjectTemplate: subjectTpl,
          messageTemplate: messageTpl,
        }),
      });
      if (!resp.ok) throw new Error('Failed to save campaign');
      await onRefresh();
      onNotify(`Saved template for "${activeCamp.name}"`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const runCampaignBatch = async (c: FeedbackCampaign) => {
    setBusy(true);
    try {
      const resp = await fetch(`/api/feedback/campaigns/${c.id}/run`, { method: 'POST' });
      const data = (await resp.json()) as { sentCount?: number; error?: string };
      if (!resp.ok) throw new Error(data.error || 'Run failed');
      await onRefresh();
      onNotify(
        data.sentCount && data.sentCount > 0
          ? `Sent ${data.sentCount} feedback reminder(s) for ${c.marketplaceId.toUpperCase()}`
          : `No new un-reminded delivered orders for ${c.marketplaceId.toUpperCase()}`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Run failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleRule = async (rule: AutomationRule) => {
    try {
      const resp = await fetch(`/api/automation/rules/${rule.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !rule.enabled }),
      });
      if (!resp.ok) throw new Error('Rule update failed');
      await onRefresh();
      onNotify(`${!rule.enabled ? 'Activated' : 'Paused'} rule "${rule.name}"`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Rule update failed', 'error');
    }
  };

  const createRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleName.trim() || !ruleAction.trim()) return;
    try {
      const resp = await fetch('/api/automation/rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: ruleName,
          triggerEvent: ruleTrigger,
          conditionSummary: ruleCondition || 'All matching channel events',
          actionSummary: ruleAction,
          marketplaceScope: 'All Channels',
        }),
      });
      if (!resp.ok) throw new Error('Create rule failed');
      setShowNewRule(false);
      setRuleName('');
      setRuleCondition('');
      setRuleAction('');
      await onRefresh();
      onNotify('Created custom channel automation rule');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Create rule failed', 'error');
    }
  };

  const previewRendered = messageTpl
    .replace(/\{\{buyer_name\}\}/g, 'Daniel Park')
    .replace(/\{\{order_id\}\}/g, 'EB-29410-8102')
    .replace(/\{\{product_title\}\}/g, 'Full-Grain Chestnut Leather Messenger Satchel 15"');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setSubTab('feedback')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'feedback'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Star className="h-3.5 w-3.5" aria-hidden="true" />
            Feedback Reminder Sequences
          </button>
          <button
            type="button"
            onClick={() => setSubTab('rules')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'rules'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Zap className="h-3.5 w-3.5" aria-hidden="true" />
            Channel Automation Rules ({rules.length})
          </button>
        </div>
      </div>

      {subTab === 'feedback' ? (
        <div className="space-y-6">
          {/* Campaign Cards */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {campaigns.map((c) => {
              const selected = activeCamp?.id === c.id;
              const conversion = c.sentCount > 0 ? Math.round((c.positiveFeedbackCount / c.sentCount) * 100) : 0;
              return (
                <div
                  key={c.id}
                  onClick={() => selectCampaign(c)}
                  className={`rounded-xl border p-4 cursor-pointer transition-colors ${
                    selected
                      ? 'border-teal-600 bg-teal-50/40 dark:border-teal-500 dark:bg-teal-950/20'
                      : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-mono text-slate-500">
                        {c.marketplaceId.toUpperCase()} · +{c.delayDaysAfterDelivery}d after delivery
                      </p>
                      <h3 className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {c.name}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleCampaign(c);
                      }}
                      className={`rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer ${
                        c.enabled
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {c.enabled ? 'Active' : 'Paused'}
                    </button>
                  </div>

                  <div className="mt-4 flex items-center justify-between text-xs border-t border-slate-100 pt-3 dark:border-slate-800">
                    <span className="text-slate-500 tabular-nums">
                      {c.sentCount} sent · {c.positiveFeedbackCount} reviews ({conversion}%)
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={(e) => {
                        e.stopPropagation();
                        runCampaignBatch(c);
                      }}
                      className="inline-flex items-center gap-1 text-teal-700 font-medium hover:underline dark:text-teal-400 cursor-pointer"
                    >
                      <Play className="h-3 w-3" aria-hidden="true" />
                      Run Now
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Template Editor + Preview */}
          {activeCamp && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Edit Sequence Template · {activeCamp.name}
                  </h2>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={saveCampaign}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    Save Template
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="fc-delay" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Send Delay (days after delivery)
                    </label>
                    <input
                      id="fc-delay"
                      type="number"
                      min={0}
                      max={30}
                      value={delayDays}
                      onChange={(e) => setDelayDays(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                  <div className="flex items-end pb-1.5">
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={excludeDisputes}
                        onChange={(e) => setExcludeDisputes(e.target.checked)}
                        className="rounded border-slate-300 text-teal-700"
                      />
                      Skip orders with open returns/disputes
                    </label>
                  </div>
                </div>

                <div>
                  <label htmlFor="fc-subj" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Subject Line
                  </label>
                  <input
                    id="fc-subj"
                    type="text"
                    value={subjectTpl}
                    onChange={(e) => setSubjectTpl(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label htmlFor="fc-msg" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Message Template (supports {'{{buyer_name}}'}, {'{{order_id}}'}, {'{{product_title}}'})
                  </label>
                  <textarea
                    id="fc-msg"
                    rows={4}
                    value={messageTpl}
                    onChange={(e) => setMessageTpl(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              {/* Rendered Preview & Dispatch Log */}
              <div className="lg:col-span-5 space-y-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-2">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Buyer Message Preview
                  </p>
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Subject: {subjectTpl.replace(/\{\{order_id\}\}/g, 'EB-29410-8102').replace(/\{\{product_title\}\}/g, 'Leather Messenger Satchel')}
                  </p>
                  <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700 leading-relaxed dark:bg-slate-800 dark:text-slate-300">
                    {previewRendered}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-2">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Recent Reminder Dispatches
                  </p>
                  <div className="space-y-2 max-h-44 overflow-y-auto">
                    {logs.slice(0, 6).map((l) => (
                      <div key={l.id} className="border-b border-slate-100 pb-2 text-[11px] dark:border-slate-800">
                        <div className="flex justify-between text-slate-500">
                          <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                            {l.orderNumber} · {l.buyerName}
                          </span>
                          <span>{l.status === 'converted' ? 'Feedback Received' : 'Sent'}</span>
                        </div>
                        <p className="mt-0.5 text-slate-600 dark:text-slate-400 line-clamp-1">
                          {l.renderedMessage}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Channel Automation Rules */
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Event-driven workflows automating stock synchronization, tracking notices, and fulfillment rules across channels.
            </p>
            <button
              type="button"
              onClick={() => setShowNewRule((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              New Automation Rule
            </button>
          </div>

          {showNewRule && (
            <form
              onSubmit={createRule}
              className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-3"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  placeholder="Rule name (e.g., Auto-Flag Expedited Orders)"
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
                <select
                  value={ruleTrigger}
                  onChange={(e) => setRuleTrigger(e.target.value as AutomationRule['triggerEvent'])}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="order_placed">Trigger: Order Placed</option>
                  <option value="order_shipped">Trigger: Order Shipped</option>
                  <option value="order_delivered">Trigger: Order Delivered</option>
                  <option value="stock_low">Trigger: Stock Low</option>
                  <option value="ticket_opened">Trigger: Ticket Opened</option>
                </select>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  placeholder="Condition (e.g., Shipping service is 2nd Day Air)"
                  value={ruleCondition}
                  onChange={(e) => setRuleCondition(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
                <input
                  type="text"
                  required
                  placeholder="Action (e.g., Prioritize in Fulfillment Queue)"
                  value={ruleAction}
                  onChange={(e) => setRuleAction(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewRule(false)}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
                >
                  Save Rule
                </button>
              </div>
            </form>
          )}

          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
            {rules.map((rule) => (
              <div key={rule.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 font-mono">
                    <span>{rule.triggerEvent}</span>
                    <span>·</span>
                    <span>{rule.marketplaceScope}</span>
                    <span>·</span>
                    <span className="tabular-nums">{rule.executionsCount} runs</span>
                  </div>
                  <h3 className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {rule.name}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    If {rule.conditionSummary} → {rule.actionSummary}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => toggleRule(rule)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                    rule.enabled
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {rule.enabled ? 'Enabled' : 'Paused'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
