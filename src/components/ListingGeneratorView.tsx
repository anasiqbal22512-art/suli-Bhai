import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  Layers,
  Lock,
  Monitor,
  Save,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES, TARGET_COUNTRIES } from '../data/catalogConstants.ts';
import type {
  ListingDraft,
  ListingTemplate,
  MarketplaceConnector,
  ProductRecord,
} from '../types/commerce.ts';
import { checkListingCompliance } from '../utils/commerceMath.ts';
import { ProductThumbnail } from './ProductThumbnail.tsx';

interface ListingGeneratorViewProps {
  products: ProductRecord[];
  marketplaces: MarketplaceConnector[];
  drafts: ListingDraft[];
  templates?: ListingTemplate[];
  selectedProductId: string | null;
  onSelectProductId: (id: string) => void;
  onRefresh: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const ListingGeneratorView: React.FC<ListingGeneratorViewProps> = ({
  products,
  marketplaces,
  drafts,
  templates = [],
  selectedProductId,
  onSelectProductId,
  onRefresh,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<'copy' | 'designer' | 'crosslist'>('copy');

  const product = products.find((p) => p.id === selectedProductId) || products[0] || null;
  const [marketplaceId, setMarketplaceId] = useState(product?.primaryMarketplace || 'ebay');
  const [country, setCountry] = useState(product?.targetCountry || 'US');
  const [language, setLanguage] = useState('en');

  const matchingDraft =
    drafts.find((d) => d.productId === product?.id && d.marketplaceId === marketplaceId) ||
    drafts.find((d) => d.productId === product?.id) ||
    null;

  const [activeDraftId, setActiveDraftId] = useState<string | null>(matchingDraft?.id || null);
  const [seoTitle, setSeoTitle] = useState(matchingDraft?.seoTitle || product?.title || '');
  const [bulletsText, setBulletsText] = useState(
    matchingDraft?.bulletPoints.join('\n') || ''
  );
  const [description, setDescription] = useState(
    matchingDraft?.descriptionHtmlSafe || ''
  );
  const [tagsText, setTagsText] = useState(
    matchingDraft?.tags.join(', ') || product?.keywords.join(', ') || ''
  );

  const [generating, setGenerating] = useState(false);
  const [showPublishModal, setShowPublishModal] = useState(false);

  // Listing Designer state
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    templates[0]?.id || 'tpl-minimal-storefront'
  );
  const activeTemplate =
    templates.find((t) => t.id === selectedTemplateId) || templates[0] || null;
  const [storeName, setStoreName] = useState(activeTemplate?.storeName || 'Global Commerce Flagship');
  const [accentColor, setAccentColor] = useState(activeTemplate?.accentColor || '#0F766E');
  const [bannerHeadline, setBannerHeadline] = useState(
    activeTemplate?.bannerHeadline || 'Fast Dispatch · Inspected Quality · 30-Day Returns'
  );
  const [shippingPolicy, setShippingPolicy] = useState(
    activeTemplate?.shippingPolicy || 'Same-day dispatch on orders before 2:00 PM EST.'
  );
  const [returnPolicy, setReturnPolicy] = useState(
    activeTemplate?.returnPolicy || 'Hassle-free 30-day returns in original packaging.'
  );
  const [warrantyText, setWarrantyText] = useState(
    activeTemplate?.warrantyText || '1-Year Quality Assurance included.'
  );
  const [showCrossPromo, setShowCrossPromo] = useState(activeTemplate?.showCrossPromo ?? true);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [copiedHtml, setCopiedHtml] = useState(false);

  // Bulk Cross-List state
  const [crossProductIds, setCrossProductIds] = useState<string[]>(() =>
    products.slice(0, 3).map((p) => p.id)
  );
  const [crossMarketplaces, setCrossMarketplaces] = useState<string[]>(['ebay', 'amazon']);
  const [priceMarkupPct, setPriceMarkupPct] = useState<number>(5);
  const [crossListingBusy, setCrossListingBusy] = useState(false);

  useEffect(() => {
    if (!activeTemplate) return;
    setStoreName(activeTemplate.storeName);
    setAccentColor(activeTemplate.accentColor);
    setBannerHeadline(activeTemplate.bannerHeadline);
    setShippingPolicy(activeTemplate.shippingPolicy);
    setReturnPolicy(activeTemplate.returnPolicy);
    setWarrantyText(activeTemplate.warrantyText);
    setShowCrossPromo(activeTemplate.showCrossPromo);
  }, [activeTemplate?.id]);

  useEffect(() => {
    if (!product) return;
    const found =
      drafts.find((d) => d.productId === product.id && d.marketplaceId === marketplaceId) ||
      drafts.find((d) => d.productId === product.id);
    if (found) {
      setActiveDraftId(found.id);
      setSeoTitle(found.seoTitle);
      setBulletsText(found.bulletPoints.join('\n'));
      setDescription(found.descriptionHtmlSafe);
      setTagsText(found.tags.join(', '));
    } else {
      setActiveDraftId(null);
      setSeoTitle(product.title);
      setBulletsText(
        Object.entries(product.specifications)
          .map(([k, v]) => `${k}: ${v}`)
          .join('\n')
      );
      setDescription(product.researchNotes?.demandSummary || product.title);
      setTagsText(product.keywords.join(', '));
    }
  }, [product?.id, drafts.length, marketplaceId]);

  const bulletItems = useMemo(
    () =>
      bulletsText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
    [bulletsText]
  );

  const crossPromoItems = useMemo(
    () => products.filter((p) => p.id !== product?.id).slice(0, 3),
    [products, product?.id]
  );

  const generatedResponsiveHtml = useMemo(() => {
    if (!product) return '';
    const bulletsHtml = bulletItems
      .map((b) => `<li style="margin-bottom:6px;">${escapeHtml(b)}</li>`)
      .join('');
    const specsHtml = Object.entries(product.specifications)
      .map(
        ([k, v]) =>
          `<tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-weight:600;color:#334155;">${escapeHtml(k)}</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#475569;">${escapeHtml(v)}</td></tr>`
      )
      .join('');
    const crossHtml = showCrossPromo
      ? `<div style="margin-top:24px;padding-top:16px;border-top:1px solid #e2e8f0;"><h3 style="margin:0 0 12px;font-size:15px;color:#0f172a;">More from ${escapeHtml(storeName)}</h3><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;">${crossPromoItems
          .map(
            (cp) =>
              `<div style="border:1px solid #e2e8f0;border-radius:8px;padding:10px;"><div style="font-size:12px;font-weight:600;color:#0f172a;">${escapeHtml(cp.title)}</div><div style="margin-top:4px;font-size:13px;font-weight:700;color:${escapeHtml(accentColor)};">$${cp.sellingPrice.toFixed(2)}</div></div>`
          )
          .join('')}</div></div>`
      : '';

    return `<div style="max-width:860px;margin:0 auto;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;background:#ffffff;">
  <div style="background:${escapeHtml(accentColor)};color:#ffffff;padding:14px 20px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
    <strong style="font-size:16px;">${escapeHtml(storeName)}</strong>
    <span style="font-size:12px;opacity:0.92;">${escapeHtml(bannerHeadline)}</span>
  </div>
  <div style="padding:22px;">
    <h1 style="margin:0 0 10px;font-size:21px;line-height:1.3;">${escapeHtml(seoTitle)}</h1>
    <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">${escapeHtml(description)}</p>
    <h2 style="margin:0 0 8px;font-size:15px;color:#0f172a;">Key Highlights</h2>
    <ul style="margin:0 0 18px;padding-left:20px;font-size:14px;color:#334155;">${bulletsHtml}</ul>
    <h2 style="margin:0 0 8px;font-size:15px;color:#0f172a;">Specifications</h2>
    <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:18px;"><tbody>${specsHtml}</tbody></table>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px;font-size:12px;color:#475569;">
      <div><strong style="display:block;color:#0f172a;margin-bottom:4px;">Shipping</strong>${escapeHtml(shippingPolicy)}</div>
      <div><strong style="display:block;color:#0f172a;margin-bottom:4px;">Returns</strong>${escapeHtml(returnPolicy)}</div>
      <div><strong style="display:block;color:#0f172a;margin-bottom:4px;">Guarantee</strong>${escapeHtml(warrantyText)}</div>
    </div>
    ${crossHtml}
  </div>
</div>`;
  }, [
    product,
    bulletItems,
    storeName,
    accentColor,
    bannerHeadline,
    seoTitle,
    description,
    shippingPolicy,
    returnPolicy,
    warrantyText,
    showCrossPromo,
    crossPromoItems,
  ]);

  if (!product) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Add or discover products first before generating marketplace listings.
        </p>
      </div>
    );
  }

  const tagsArray = tagsText
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  const compliance = checkListingCompliance(marketplaceId, seoTitle, tagsArray);

  const generateListing = async (mode: 'ai' | 'structured') => {
    setGenerating(true);
    try {
      const resp = await fetch('/api/listings/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: product.id,
          marketplaceId,
          country,
          language,
          mode,
        }),
      });
      const data = (await resp.json()) as { draft?: ListingDraft; error?: string };
      if (!resp.ok || !data.draft) throw new Error(data.error || 'Generation failed');
      setActiveDraftId(data.draft.id);
      setSeoTitle(data.draft.seoTitle);
      setBulletsText(data.draft.bulletPoints.join('\n'));
      setDescription(data.draft.descriptionHtmlSafe);
      setTagsText(data.draft.tags.join(', '));
      await onRefresh();
      onNotify(
        mode === 'ai'
          ? 'Generated AI-optimized marketplace listing draft'
          : 'Built structured compliance listing draft'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Generation failed', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const saveDraftEdits = async () => {
    if (!activeDraftId) {
      await generateListing('structured');
      return;
    }
    try {
      const resp = await fetch(`/api/listings/${activeDraftId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          marketplaceId,
          country,
          language,
          seoTitle,
          bulletPoints: bulletItems,
          descriptionHtmlSafe: description,
          tags: tagsArray,
        }),
      });
      if (!resp.ok) throw new Error('Save failed');
      await onRefresh();
      onNotify('Saved listing draft changes');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Save failed', 'error');
    }
  };

  const authorizePublish = async () => {
    if (!activeDraftId) return;
    try {
      const resp = await fetch(`/api/listings/${activeDraftId}/authorize-publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ explicitConfirmation: true }),
      });
      const data = (await resp.json()) as { error?: string };
      if (!resp.ok) throw new Error(data.error || 'Authorization blocked');
      setShowPublishModal(false);
      await onRefresh();
      onNotify('Draft authorized for export');
    } catch (err) {
      setShowPublishModal(false);
      onNotify(err instanceof Error ? err.message : 'Publish gate blocked', 'error');
    }
  };

  const exportDraftJson = () => {
    const payload = {
      sku: product.sku,
      marketplaceId,
      country,
      language,
      seoTitle,
      bulletPoints: bulletItems,
      description,
      tags: tagsArray,
      suggestedPrice: product.sellingPrice,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${product.sku}-${marketplaceId}-listing.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const saveDesignerTemplate = async () => {
    if (!activeTemplate) return;
    try {
      const resp = await fetch(`/api/listing-templates/${activeTemplate.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storeName,
          accentColor,
          bannerHeadline,
          shippingPolicy,
          returnPolicy,
          warrantyText,
          showCrossPromo,
        }),
      });
      if (!resp.ok) throw new Error('Failed to save template');
      await onRefresh();
      onNotify(`Saved template "${activeTemplate.name}"`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Save failed', 'error');
    }
  };

  const copyHtmlTemplate = async () => {
    try {
      await navigator.clipboard.writeText(generatedResponsiveHtml);
      setCopiedHtml(true);
      onNotify('Copied responsive listing HTML to clipboard');
      setTimeout(() => setCopiedHtml(false), 2000);
    } catch {
      onNotify('Clipboard access blocked by browser', 'error');
    }
  };

  const downloadHtmlTemplate = () => {
    const blob = new Blob([generatedResponsiveHtml], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${product.sku}-listing-template.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const runBulkCrossList = async () => {
    setCrossListingBusy(true);
    try {
      const resp = await fetch('/api/listings/bulk-cross-list', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productIds: crossProductIds,
          marketplaceIds: crossMarketplaces,
          priceMarkupPct,
          language,
        }),
      });
      const data = (await resp.json()) as { createdCount?: number; error?: string };
      if (!resp.ok) throw new Error(data.error || 'Cross-listing failed');
      await onRefresh();
      onNotify(`Created ${data.createdCount} cross-listed channel drafts`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Bulk cross-list failed', 'error');
    } finally {
      setCrossListingBusy(false);
    }
  };

  const exportListingsCsv = () => {
    const header = ['DraftID', 'SKU', 'Marketplace', 'Country', 'Price', 'Title', 'Status'].join(',');
    const rows = drafts.map((d) => {
      const p = products.find((item) => item.id === d.productId);
      const safeTitle = `"${d.seoTitle.replace(/"/g, '""')}"`;
      return [d.id, p?.sku || d.productId, d.marketplaceId, d.country, d.suggestedPrice.toFixed(2), safeTitle, d.status].join(',');
    });
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `multi-channel-listings-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`Exported ${drafts.length} listing drafts as CSV`);
  };

  return (
    <div className="space-y-6">
      {/* Studio Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
          <button
            type="button"
            onClick={() => setSubTab('copy')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              subTab === 'copy'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            AI Copy & SEO
          </button>
          <button
            type="button"
            onClick={() => setSubTab('designer')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              subTab === 'designer'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
            HTML Listing Designer
          </button>
          <button
            type="button"
            onClick={() => setSubTab('crosslist')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              subTab === 'crosslist'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            Bulk Cross-List & CSV
          </button>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          {drafts.length} saved drafts · {templates.length} HTML storefront templates
        </p>
      </div>

      {/* Product & Channel Selector (shared for Copy + Designer) */}
      {subTab !== 'crosslist' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="lg-product" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Product
              </label>
              <select
                id="lg-product"
                value={product.id}
                onChange={(e) => onSelectProductId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku} · {p.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="lg-marketplace" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Target Marketplace
              </label>
              <select
                id="lg-marketplace"
                value={marketplaceId}
                onChange={(e) => setMarketplaceId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {marketplaces.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="lg-country" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Target Country
              </label>
              <select
                id="lg-country"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {TARGET_COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} · {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="lg-lang" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Output Language
              </label>
              <select
                id="lg-lang"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {subTab === 'copy' && (
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <button
                type="button"
                disabled={generating}
                onClick={() => generateListing('ai')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                {generating ? 'Generating...' : 'Generate with Assigned AI'}
              </button>
              <button
                type="button"
                disabled={generating}
                onClick={() => generateListing('structured')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                Build Rule-Based Draft
              </button>
              <button
                type="button"
                onClick={saveDraftEdits}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                Save Draft
              </button>
              <button
                type="button"
                onClick={exportDraftJson}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Export JSON
              </button>
              <button
                type="button"
                onClick={() => setShowPublishModal(true)}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                Authorize Export
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 1: AI Copy & SEO */}
      {subTab === 'copy' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="lg-title" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                SEO Listing Title
              </label>
              <span
                className={`font-mono text-xs tabular-nums ${
                  compliance.titleCompliant
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {compliance.titleLength} / {compliance.titleMaxChars} chars
              </span>
            </div>
            <input
              id="lg-title"
              type="text"
              value={seoTitle}
              onChange={(e) => setSeoTitle(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="lg-bullets" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Key Feature Bullet Points (one per line)
            </label>
            <textarea
              id="lg-bullets"
              rows={4}
              value={bulletsText}
              onChange={(e) => setBulletsText(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="lg-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Product Description
            </label>
            <textarea
              id="lg-desc"
              rows={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="lg-tags" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Search Keywords / Backend Tags (comma-separated)
              </label>
              <span
                className={`font-mono text-xs tabular-nums ${
                  compliance.tagsCompliant
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {compliance.tagCount} / {compliance.maxTags} tags
              </span>
            </div>
            <input
              id="lg-tags"
              type="text"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        </div>
      )}

      {/* TAB 2: 3Dsellers HTML Listing Designer */}
      {subTab === 'designer' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Template & Policy Controls */}
          <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Responsive HTML Template
              </h2>
              <button
                type="button"
                onClick={saveDesignerTemplate}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                Save Template
              </button>
            </div>

            <div>
              <label htmlFor="tpl-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Template Layout
              </label>
              <select
                id="tpl-select"
                value={selectedTemplateId}
                onChange={(e) => setSelectedTemplateId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label htmlFor="tpl-store" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Storefront Name
                </label>
                <input
                  id="tpl-store"
                  type="text"
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="tpl-color" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Brand Color
                </label>
                <input
                  id="tpl-color"
                  type="color"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white p-1 dark:border-slate-700 dark:bg-slate-800 cursor-pointer"
                />
              </div>
            </div>

            <div>
              <label htmlFor="tpl-banner" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Header Trust Bar
              </label>
              <input
                id="tpl-banner"
                type="text"
                value={bannerHeadline}
                onChange={(e) => setBannerHeadline(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="tpl-ship" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Shipping Policy Block
              </label>
              <textarea
                id="tpl-ship"
                rows={2}
                value={shippingPolicy}
                onChange={(e) => setShippingPolicy(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="tpl-ret" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Returns & Guarantee
              </label>
              <textarea
                id="tpl-ret"
                rows={2}
                value={returnPolicy}
                onChange={(e) => setReturnPolicy(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={showCrossPromo}
                onChange={(e) => setShowCrossPromo(e.target.checked)}
                className="rounded border-slate-300 text-teal-700"
              />
              Include Store Cross-Promotion Strip ({crossPromoItems.length} related items)
            </label>

            <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={copyHtmlTemplate}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedHtml ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedHtml ? 'Copied HTML' : 'Copy eBay/Store HTML'}
              </button>
              <button
                type="button"
                onClick={downloadHtmlTemplate}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Download .html
              </button>
            </div>
          </div>

          {/* Live Responsive Preview */}
          <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Live Storefront Preview
              </h2>
              <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setPreviewViewport('desktop')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    previewViewport === 'desktop'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
                  Desktop
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewViewport('mobile')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    previewViewport === 'mobile'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                  Mobile
                </button>
              </div>
            </div>

            <div className="flex justify-center bg-slate-50 dark:bg-slate-950 rounded-lg p-4 border border-slate-200 dark:border-slate-800">
              <div
                className={`w-full overflow-hidden rounded-lg border border-slate-200 bg-white text-slate-900 shadow-xs transition-all ${
                  previewViewport === 'mobile' ? 'max-w-[360px]' : 'max-w-full'
                }`}
              >
                <div
                  style={{ backgroundColor: accentColor }}
                  className="px-4 py-3 text-white flex flex-wrap items-center justify-between gap-2"
                >
                  <span className="font-display text-sm font-bold">{storeName}</span>
                  <span className="text-[11px] opacity-90">{bannerHeadline}</span>
                </div>

                <div className="p-5 space-y-4">
                  <div className={`flex gap-4 ${previewViewport === 'mobile' ? 'flex-col' : 'flex-row items-start'}`}>
                    <ProductThumbnail
                      src={product.imageUrl}
                      alt={product.title}
                      category={product.category}
                      className="h-24 w-24 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-xs text-slate-500">
                        {product.sku} · {product.category}
                      </p>
                      <h3 className="mt-1 font-display text-base font-bold text-slate-900 leading-snug">
                        {seoTitle}
                      </h3>
                      <p className="mt-1 font-mono text-sm font-semibold tabular-nums" style={{ color: accentColor }}>
                        ${product.sellingPrice.toFixed(2)}
                      </p>
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed">{description}</p>

                  {bulletItems.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold text-slate-900 mb-1.5">Key Highlights</h4>
                      <ul className="list-disc pl-5 space-y-1 text-xs text-slate-700">
                        {bulletItems.map((b, i) => (
                          <li key={i}>{b}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-t border-slate-100 pt-3 text-[11px] text-slate-600">
                    <div>
                      <p className="font-semibold text-slate-900">Shipping</p>
                      <p className="mt-0.5">{shippingPolicy}</p>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-900">Returns</p>
                      <p className="mt-0.5">{returnPolicy}</p>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-900">Guarantee</p>
                      <p className="mt-0.5">{warrantyText}</p>
                    </div>
                  </div>

                  {showCrossPromo && crossPromoItems.length > 0 && (
                    <div className="border-t border-slate-100 pt-3">
                      <p className="text-xs font-semibold text-slate-900 mb-2">
                        More from {storeName}
                      </p>
                      <div className="grid grid-cols-3 gap-2">
                        {crossPromoItems.map((cp) => (
                          <div key={cp.id} className="rounded-md border border-slate-200 p-2">
                            <p className="text-[11px] font-medium text-slate-800 line-clamp-2">{cp.title}</p>
                            <p className="mt-1 font-mono text-xs font-semibold tabular-nums" style={{ color: accentColor }}>
                              ${cp.sellingPrice.toFixed(2)}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Bulk Cross-List & CSV */}
      {subTab === 'crosslist' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Multi-Channel Bulk Cross-Lister
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Select products and target marketplaces to generate compliant channel drafts with automated price markup rules.
                </p>
              </div>
              <button
                type="button"
                onClick={exportListingsCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Export All Drafts (CSV)
              </button>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              {/* Product Checkboxes */}
              <div className="lg:col-span-2 space-y-2">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  1. Choose Catalog Products ({crossProductIds.length} selected)
                </p>
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {products.map((p) => {
                    const checked = crossProductIds.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setCrossProductIds((prev) =>
                                checked ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                              )
                            }
                            className="rounded border-slate-300 text-teal-700"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                              {p.title}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {p.sku} · {p.category}
                            </p>
                          </div>
                        </div>
                        <span className="font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-300 shrink-0">
                          ${p.sellingPrice.toFixed(2)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Channel Rules */}
              <div className="space-y-4">
                <div>
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                    2. Target Marketplaces
                  </p>
                  <div className="space-y-2">
                    {marketplaces.map((m) => {
                      const active = crossMarketplaces.includes(m.id);
                      return (
                        <label
                          key={m.id}
                          className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800 cursor-pointer"
                        >
                          <span className="flex items-center gap-2 font-medium text-slate-800 dark:text-slate-200">
                            <input
                              type="checkbox"
                              checked={active}
                              onChange={() =>
                                setCrossMarketplaces((prev) =>
                                  active ? prev.filter((id) => id !== m.id) : [...prev, m.id]
                                )
                              }
                              className="rounded border-slate-300 text-teal-700"
                            />
                            {m.name}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {m.defaultFeePct}% fee
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label htmlFor="cross-markup" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Channel Price Adjustment Rule (%)
                  </label>
                  <input
                    id="cross-markup"
                    type="number"
                    value={priceMarkupPct}
                    onChange={(e) => setPriceMarkupPct(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Automatically adjusts price to offset marketplace referral fees.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={crossListingBusy || crossProductIds.length === 0 || crossMarketplaces.length === 0}
                  onClick={runBulkCrossList}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                  {crossListingBusy
                    ? 'Cross-Listing...'
                    : `Create ${crossProductIds.length * crossMarketplaces.length} Channel Drafts`}
                </button>
              </div>
            </div>
          </div>

          {/* Saved Channel Drafts Table */}
          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Cross-Listed Channel Drafts
              </h3>
              <span className="text-xs text-slate-500 tabular-nums">{drafts.length} total</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Channel</th>
                    <th className="px-4 py-2.5 font-medium">SEO Title</th>
                    <th className="px-4 py-2.5 font-medium text-right">Listed Price</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {drafts.slice(0, 12).map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {d.marketplaceId.toUpperCase()} · {d.country}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300 max-w-md truncate">
                        {d.seoTitle}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        ${d.suggestedPrice.toFixed(2)}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {d.status === 'authorized_export' ? 'Authorized for Export' : 'Draft Ready'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Explicit Publish Authorization Modal */}
      {showPublishModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-pub-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-lg dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start gap-3">
              <ShieldCheck className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h3 id="auth-pub-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Explicit Seller Authorization Check
                </h3>
                <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Marketplace publishing is disabled by default. Authorizing this draft requires Global Marketplace Publishing to be unlocked in Settings and publishing enabled on{' '}
                  <strong>{marketplaceId.toUpperCase()}</strong>.
                </p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPublishModal(false)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={authorizePublish}
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
              >
                Confirm Authorization
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
