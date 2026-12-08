import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  RefreshCw,
  Search,
  ShoppingCart,
  Upload,
} from 'lucide-react';
import type { InventoryItem } from '../types/commerce.ts';
import { ProductThumbnail } from './ProductThumbnail.tsx';

interface InventorySyncViewProps {
  items: InventoryItem[];
  onRefresh: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export const InventorySyncView: React.FC<InventorySyncViewProps> = ({
  items,
  onRefresh,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | InventoryItem['syncStatus']>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showCsvImport, setShowCsvImport] = useState(false);
  const [csvText, setCsvText] = useState(
    'SKU,Stock,Warehouse\nUC-LTH-104,52,WH-US-EAST-A1\nUC-HOM-315,24,WH-US-WEST-C2'
  );
  const [stockDrafts, setStockDrafts] = useState<Record<string, { masterStock: number; bufferQty: number }>>({});

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'all' && item.syncStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        item.sku.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.warehouseLocation.toLowerCase().includes(q)
      );
    });
  }, [items, search, statusFilter]);

  const metrics = useMemo(() => {
    const totalUnits = items.reduce((s, i) => s + i.masterStock, 0);
    const totalValue = items.reduce((s, i) => s + i.masterStock * i.unitCost, 0);
    const lowOrOut = items.filter((i) => i.syncStatus === 'low_stock' || i.syncStatus === 'out_of_stock').length;
    const activeLinks = items.reduce(
      (s, i) => s + i.channels.filter((c) => c.active).length,
      0
    );
    return { totalUnits, totalValue, lowOrOut, activeLinks };
  }, [items]);

  const saveStock = async (item: InventoryItem) => {
    const draft = stockDrafts[item.id] ?? {
      masterStock: item.masterStock,
      bufferQty: item.bufferQty,
    };
    setBusyId(item.id);
    try {
      const resp = await fetch(`/api/inventory/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      if (!resp.ok) throw new Error('Update failed');
      await onRefresh();
      onNotify(`Synced ${item.sku} stock across channels`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Stock update failed', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const syncItem = async (item: InventoryItem) => {
    setBusyId(item.id);
    try {
      const resp = await fetch(`/api/inventory/${item.id}/sync`, { method: 'POST' });
      if (!resp.ok) throw new Error('Sync failed');
      await onRefresh();
      onNotify(`Pushed real-time inventory sync for ${item.sku}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Sync failed', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const simulateSale = async (item: InventoryItem, marketplaceId: string) => {
    setBusyId(item.id);
    try {
      const resp = await fetch(`/api/inventory/${item.id}/simulate-sale`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ marketplaceId, quantity: 1 }),
      });
      if (!resp.ok) throw new Error('Simulation failed');
      await onRefresh();
      onNotify(`Simulated 1 sale on ${marketplaceId.toUpperCase()} — channel stock updated`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Simulation failed', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const applyCsvImport = async () => {
    const lines = csvText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const rows = lines
      .slice(lines[0]?.toLowerCase().startsWith('sku') ? 1 : 0)
      .map((line) => {
        const [sku, stockStr, warehouseLocation] = line.split(',').map((s) => s.trim());
        return {
          sku,
          stock: stockStr !== undefined && stockStr !== '' ? Number(stockStr) : undefined,
          warehouseLocation,
        };
      })
      .filter((r) => r.sku);

    try {
      const resp = await fetch('/api/inventory/import-csv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows }),
      });
      const data = (await resp.json()) as { updatedCount?: number; error?: string };
      if (!resp.ok) throw new Error(data.error || 'Import failed');
      setShowCsvImport(false);
      await onRefresh();
      onNotify(`CSV updated ${data.updatedCount} SKU(s) across all channels`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'CSV import failed', 'error');
    }
  };

  const exportInventoryCsv = () => {
    const header = ['SKU', 'Stock', 'Buffer', 'Warehouse', 'SyncStatus', 'ActiveChannels'].join(',');
    const rows = items.map((i) =>
      [
        i.sku,
        i.masterStock,
        i.bufferQty,
        i.warehouseLocation,
        i.syncStatus,
        i.channels.filter((c) => c.active).length,
      ].join(',')
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `inventory-sync-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">Master SKUs Tracked</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {items.length}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">{metrics.totalUnits} total units</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">Stock Cost Valuation</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            ${metrics.totalValue.toFixed(0)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Wholesale landed basis</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">Active Channel Listings</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-teal-700 dark:text-teal-400">
            {metrics.activeLinks}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">eBay · Amazon · Etsy</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">Low / Out-of-Stock Alerts</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
            {metrics.lowOrOut}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Oversell protection active</p>
        </div>
      </div>

      {/* Filter & Actions Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[240px]">
          <div className="relative flex-1 max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search SKU, product, bin..."
              className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            {(['all', 'synced', 'low_stock', 'out_of_stock'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === st
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {st === 'all'
                  ? 'All'
                  : st === 'synced'
                    ? 'Synced'
                    : st === 'low_stock'
                      ? 'Low Stock'
                      : 'Out of Stock'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCsvImport((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            CSV Stock Update
          </button>
          <button
            type="button"
            onClick={exportInventoryCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Inline CSV Import Panel */}
      {showCsvImport && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Bulk CSV Stock Import
              </h3>
              <p className="text-xs text-slate-500">
                Format: <code className="font-mono">SKU,Stock,Warehouse</code> (one SKU per line)
              </p>
            </div>
            <button
              type="button"
              onClick={applyCsvImport}
              className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Apply CSV & Sync Channels
            </button>
          </div>
          <textarea
            rows={4}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-slate-50 p-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>
      )}

      {/* Multi-Channel Inventory Table */}
      <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50/60 text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">SKU / Product</th>
                <th className="px-4 py-3 font-medium">Master Stock</th>
                <th className="px-4 py-3 font-medium">Buffer</th>
                <th className="px-4 py-3 font-medium">Channel Quantities</th>
                <th className="px-4 py-3 font-medium">Sync State</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No matching SKUs found. Adjust filters or clear search.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => {
                  const draft = stockDrafts[item.id] ?? {
                    masterStock: item.masterStock,
                    bufferQty: item.bufferQty,
                  };
                  const isLow = item.syncStatus === 'low_stock' || item.syncStatus === 'out_of_stock';
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3 min-w-[220px]">
                          <ProductThumbnail
                            src={item.imageUrl}
                            alt={item.title}
                            category={item.warehouseLocation}
                            className="h-10 w-10 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[240px]">
                              {item.title}
                            </p>
                            <p className="text-[11px] text-slate-500 font-mono">
                              {item.sku} · {item.warehouseLocation}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        <input
                          type="number"
                          min={0}
                          aria-label={`Master stock for ${item.sku}`}
                          value={draft.masterStock}
                          onChange={(e) =>
                            setStockDrafts((prev) => ({
                              ...prev,
                              [item.id]: { ...draft, masterStock: Number(e.target.value) },
                            }))
                          }
                          className="w-20 rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                        />
                      </td>

                      <td className="px-4 py-3">
                        <input
                          type="number"
                          min={0}
                          aria-label={`Safety buffer for ${item.sku}`}
                          value={draft.bufferQty}
                          onChange={(e) =>
                            setStockDrafts((prev) => ({
                              ...prev,
                              [item.id]: { ...draft, bufferQty: Number(e.target.value) },
                            }))
                          }
                          className="w-16 rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                        />
                      </td>

                      <td className="px-4 py-3">
                        <div className="space-y-1 min-w-[210px]">
                          {item.channels.map((ch) => (
                            <div key={ch.marketplaceId} className="flex items-center justify-between gap-3 text-[11px]">
                              <span className="text-slate-600 dark:text-slate-400">
                                {ch.marketplaceName}
                              </span>
                              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                                {ch.active ? `${ch.syncedQty} units` : 'Paused'} · ${ch.listedPrice.toFixed(2)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                            item.syncStatus === 'out_of_stock'
                              ? 'text-rose-600 dark:text-rose-400'
                              : isLow
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {isLow && <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}
                          {item.syncStatus === 'out_of_stock'
                            ? 'Out of Stock (Paused)'
                            : item.syncStatus === 'low_stock'
                              ? `Low Stock (≤${item.lowStockThreshold})`
                              : 'Synced'}
                        </span>
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => saveStock(item)}
                            className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => simulateSale(item, 'ebay')}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                            title="Simulate a sale on eBay and propagate remaining stock to Amazon & Etsy"
                          >
                            <ShoppingCart className="h-3 w-3" aria-hidden="true" />
                            -1 Sale
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => syncItem(item)}
                            className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-teal-800 cursor-pointer"
                          >
                            <RefreshCw className="h-3 w-3" aria-hidden="true" />
                            Sync
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
