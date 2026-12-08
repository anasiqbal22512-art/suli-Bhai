import React, { useMemo, useState } from 'react';
import {
  Calculator,
  CheckSquare,
  Package,
  Printer,
  Truck,
} from 'lucide-react';
import type { ChannelOrder } from '../types/commerce.ts';

interface OrdersShippingViewProps {
  orders: ChannelOrder[];
  onRefresh: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

interface ShippingRate {
  carrier: string;
  service: string;
  estimatedDays: string;
  rateUsd: number;
  recommended: boolean;
}

export const OrdersShippingView: React.FC<OrdersShippingViewProps> = ({
  orders,
  onRefresh,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<'orders' | 'calculator'>('orders');
  const [statusFilter, setStatusFilter] = useState<'all' | ChannelOrder['status']>('all');
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [activeOrder, setActiveOrder] = useState<ChannelOrder | null>(orders[0] || null);
  const [showPackingSlip, setShowPackingSlip] = useState(false);

  // Fulfillment form state
  const [carrier, setCarrier] = useState('USPS');
  const [serviceLevel, setServiceLevel] = useState('Priority Mail');
  const [trackingInput, setTrackingInput] = useState('');
  const [busy, setBusy] = useState(false);

  // Shipping Calculator state
  const [weightOz, setWeightOz] = useState(36);
  const [lengthIn, setLengthIn] = useState(14);
  const [widthIn, setWidthIn] = useState(10);
  const [heightIn, setHeightIn] = useState(5);
  const [zone, setZone] = useState<'domestic' | 'regional' | 'international'>('domestic');
  const [ratesResult, setRatesResult] = useState<{
    billableOz: number;
    dimWeightOz: number;
    rates: ShippingRate[];
  } | null>(null);

  const filteredOrders = useMemo(
    () => orders.filter((o) => statusFilter === 'all' || o.status === statusFilter),
    [orders, statusFilter]
  );

  const orderCounts = useMemo(
    () => ({
      awaiting: orders.filter((o) => o.status === 'awaiting_shipment').length,
      multiItem: orders.filter((o) => o.isMultiItem).length,
      shipped: orders.filter((o) => o.status === 'shipped' || o.status === 'delivered').length,
      returns: orders.filter((o) => o.status === 'return_requested').length,
    }),
    [orders]
  );

  const fulfillOrder = async (order: ChannelOrder, nextStatus: ChannelOrder['status']) => {
    setBusy(true);
    try {
      const resp = await fetch(`/api/orders/${order.id}/fulfill`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: nextStatus,
          carrier,
          serviceLevel,
          trackingNumber: trackingInput || order.trackingNumber,
        }),
      });
      const data = (await resp.json()) as { order?: ChannelOrder; error?: string };
      if (!resp.ok || !data.order) throw new Error(data.error || 'Fulfillment failed');
      setActiveOrder(data.order);
      setTrackingInput('');
      await onRefresh();
      onNotify(`Order ${order.orderNumber} updated to ${nextStatus.replace('_', ' ')}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Fulfillment failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const bulkFulfill = async (nextStatus: ChannelOrder['status']) => {
    if (selectedOrderIds.length === 0) return;
    setBusy(true);
    try {
      const resp = await fetch('/api/orders/bulk-fulfill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderIds: selectedOrderIds,
          status: nextStatus,
          carrier,
          serviceLevel,
        }),
      });
      const data = (await resp.json()) as { updatedCount?: number; error?: string };
      if (!resp.ok) throw new Error(data.error || 'Bulk action failed');
      setSelectedOrderIds([]);
      await onRefresh();
      onNotify(`Bulk updated ${data.updatedCount} order(s)`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Bulk action failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const calculateShipping = async () => {
    try {
      const resp = await fetch('/api/shipping/calculate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weightOz, lengthIn, widthIn, heightIn, zone }),
      });
      const data = (await resp.json()) as {
        billableOz: number;
        dimWeightOz: number;
        rates: ShippingRate[];
      };
      if (!resp.ok) throw new Error('Calculation failed');
      setRatesResult(data);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Rate calculation failed', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setSubTab('orders')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'orders'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Package className="h-3.5 w-3.5" aria-hidden="true" />
            Unified Orders ({orders.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab('calculator');
              if (!ratesResult) calculateShipping();
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'calculator'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
            Shipping Rate Calculator
          </button>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          {orderCounts.awaiting} awaiting shipment · {orderCounts.multiItem} multi-item · {orderCounts.returns} return case
        </p>
      </div>

      {subTab === 'orders' ? (
        <>
          {/* Status Filter & Bulk Fulfillment Bar */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              {(
                [
                  ['all', 'All'],
                  ['awaiting_shipment', 'Awaiting Shipment'],
                  ['label_printed', 'Label Printed'],
                  ['shipped', 'Shipped'],
                  ['delivered', 'Delivered'],
                  ['return_requested', 'Return'],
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

            {selectedOrderIds.length > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500 tabular-nums">
                  {selectedOrderIds.length} selected
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => bulkFulfill('label_printed')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  Bulk Print Labels
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => bulkFulfill('shipped')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                  Mark Shipped
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Orders Table */}
            <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/60 text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2.5 w-8">
                        <span className="sr-only">Select</span>
                      </th>
                      <th className="px-3 py-2.5 font-medium">Order / Channel</th>
                      <th className="px-3 py-2.5 font-medium">Buyer</th>
                      <th className="px-3 py-2.5 font-medium text-right">Total</th>
                      <th className="px-3 py-2.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredOrders.map((order) => {
                      const checked = selectedOrderIds.includes(order.id);
                      const isSelected = activeOrder?.id === order.id;
                      const totalUnits = order.items.reduce((s, i) => s + i.quantity, 0);
                      return (
                        <tr
                          key={order.id}
                          onClick={() => setActiveOrder(order)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-teal-50/60 dark:bg-teal-950/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td
                            className="px-3 py-3"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              aria-label={`Select order ${order.orderNumber}`}
                              checked={checked}
                              onChange={() =>
                                setSelectedOrderIds((prev) =>
                                  checked ? prev.filter((id) => id !== order.id) : [...prev, order.id]
                                )
                              }
                              className="rounded border-slate-300 text-teal-700"
                            />
                          </td>
                          <td className="px-3 py-3">
                            <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              {order.orderNumber}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {order.marketplaceName}
                              {order.isMultiItem ? ` · Multi-Item (${totalUnits} units)` : ` · ${totalUnits} unit`}
                            </p>
                          </td>
                          <td className="px-3 py-3 text-slate-700 dark:text-slate-300">
                            {order.buyerName}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                            ${order.totalAmount.toFixed(2)}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-slate-600 dark:text-slate-400">
                            {order.status.replace(/_/g, ' ')}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Active Order Fulfillment Panel */}
            <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
              {activeOrder ? (
                <>
                  <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                    <div>
                      <p className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                        {activeOrder.orderNumber}
                      </p>
                      <p className="text-xs text-slate-500">
                        {activeOrder.marketplaceName} · {activeOrder.buyerName}
                        {activeOrder.isMultiItem ? ' · Multi-Item Packing Check' : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPackingSlip(true)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                      Packing Slip
                    </button>
                  </div>

                  <div>
                    <p className="text-xs font-medium text-slate-700 dark:text-slate-300">Ship To</p>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                      {activeOrder.shippingAddress}
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                      Parcel: {activeOrder.weightOz} oz · {activeOrder.dimensionsIn} in
                    </p>
                  </div>

                  <div className="space-y-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <p className="text-xs font-medium text-slate-700 dark:text-slate-300">Line Items</p>
                    {activeOrder.items.map((item, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-700 dark:text-slate-300 truncate">
                          <span className="font-mono font-semibold">{item.quantity}×</span> {item.title}
                        </span>
                        <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400 shrink-0">
                          ${(item.unitPrice * item.quantity).toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="ord-carrier" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                          Carrier
                        </label>
                        <select
                          id="ord-carrier"
                          value={carrier}
                          onChange={(e) => setCarrier(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                        >
                          <option value="USPS">USPS</option>
                          <option value="UPS">UPS</option>
                          <option value="FedEx">FedEx</option>
                          <option value="DHL">DHL Express</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="ord-service" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                          Service
                        </label>
                        <input
                          id="ord-service"
                          type="text"
                          value={serviceLevel}
                          onChange={(e) => setServiceLevel(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="ord-trk" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Tracking Number {activeOrder.trackingNumber ? `(Current: ${activeOrder.trackingNumber})` : ''}
                      </label>
                      <input
                        id="ord-trk"
                        type="text"
                        value={trackingInput}
                        onChange={(e) => setTrackingInput(e.target.value)}
                        placeholder="Leave blank to auto-generate tracking"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => fulfillOrder(activeOrder, 'label_printed')}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Print Label
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => fulfillOrder(activeOrder, 'shipped')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                        Dispatch & Upload Tracking
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => fulfillOrder(activeOrder, 'delivered')}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-400 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
                        Mark Delivered
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <p className="text-xs text-slate-500">Select an order from the list to manage fulfillment.</p>
              )}
            </div>
          </div>
        </>
      ) : (
        /* Shipping Rate Calculator */
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Parcel Specifications
            </h2>
            <div>
              <label htmlFor="sc-wt" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Weight (oz)
              </label>
              <input
                id="sc-wt"
                type="number"
                min={1}
                value={weightOz}
                onChange={(e) => setWeightOz(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label htmlFor="sc-l" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  L (in)
                </label>
                <input
                  id="sc-l"
                  type="number"
                  min={1}
                  value={lengthIn}
                  onChange={(e) => setLengthIn(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="sc-w" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  W (in)
                </label>
                <input
                  id="sc-w"
                  type="number"
                  min={1}
                  value={widthIn}
                  onChange={(e) => setWidthIn(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="sc-h" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  H (in)
                </label>
                <input
                  id="sc-h"
                  type="number"
                  min={1}
                  value={heightIn}
                  onChange={(e) => setHeightIn(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label htmlFor="sc-zone" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Shipping Zone
              </label>
              <select
                id="sc-zone"
                value={zone}
                onChange={(e) => setZone(e.target.value as 'domestic' | 'regional' | 'international')}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="domestic">Domestic (US Contiguous)</option>
                <option value="regional">Cross-Country / Regional</option>
                <option value="international">International</option>
              </select>
            </div>

            <button
              type="button"
              onClick={calculateShipping}
              className="w-full rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
            >
              Compare Carrier Rates
            </button>
          </div>

          <div className="lg:col-span-8 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Carrier Rate Comparison
              </h2>
              {ratesResult && (
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  Billable: {ratesResult.billableOz} oz (Dim: {ratesResult.dimWeightOz} oz)
                </span>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Carrier</th>
                    <th className="px-4 py-2.5 font-medium">Service</th>
                    <th className="px-4 py-2.5 font-medium">Transit Estimate</th>
                    <th className="px-4 py-2.5 font-medium text-right">Estimated Rate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(ratesResult?.rates || []).map((r, i) => (
                    <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">
                        {r.carrier}
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                        {r.service} {r.recommended ? '· Recommended' : ''}
                      </td>
                      <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                        {r.estimatedDays}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        ${r.rateUsd.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Printable Packing Slip Modal */}
      {showPackingSlip && activeOrder && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="slip-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 text-slate-900 shadow-lg">
            <div className="flex items-start justify-between border-b border-slate-200 pb-4">
              <div>
                <h3 id="slip-title" className="font-display text-base font-bold">
                  Packing Slip & Pick List
                </h3>
                <p className="text-xs text-slate-500 font-mono">
                  Order {activeOrder.orderNumber} · {activeOrder.marketplaceName}
                </p>
              </div>
              <span className="font-mono text-xs text-slate-600 tabular-nums">
                {new Date(activeOrder.orderedAt).toLocaleDateString()}
              </span>
            </div>

            <div className="mt-4 text-xs">
              <p className="font-semibold text-slate-900">Ship To: {activeOrder.buyerName}</p>
              <p className="text-slate-600">{activeOrder.shippingAddress}</p>
            </div>

            <table className="mt-4 w-full text-left text-xs border-t border-b border-slate-200">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2">SKU</th>
                  <th className="py-2">Item</th>
                  <th className="py-2 text-right">Qty</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activeOrder.items.map((item, idx) => (
                  <tr key={idx}>
                    <td className="py-2 font-mono">{item.sku}</td>
                    <td className="py-2">{item.title}</td>
                    <td className="py-2 text-right font-mono font-bold tabular-nums">{item.quantity}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPackingSlip(false)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  window.print();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                Print Slip
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
