import { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { apiRequest, formatCurrency, formatDateTime, getAuthToken } from '../lib/api';
import { PartnerPayout, PaymentTransaction } from '../types';
import { StatusLabel } from './StatusLabel';

export function FinanceView({ liveTick }: { liveTick: number }) {
  const [tab, setTab] = useState<'payments' | 'payouts'>('payments');
  const [payments, setPayments] = useState<PaymentTransaction[]>([]);
  const [payouts, setPayouts] = useState<PartnerPayout[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [payoutTxnInput, setPayoutTxnInput] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setError(null);
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (statusFilter) params.set('status', statusFilter);
    try {
      const [payRes, poRes] = await Promise.all([
        apiRequest<{ payments: PaymentTransaction[] }>(`/api/admin/payments?${params.toString()}`),
        apiRequest<{ payouts: PartnerPayout[] }>('/api/admin/payouts'),
      ]);
      setPayments(payRes.payments);
      setPayouts(poRes.payouts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load financial records');
    } finally {
      setLoading(false);
    }
  }, [q, statusFilter]);

  useEffect(() => {
    void load();
  }, [load, liveTick]);

  const verifyPayment = async (transactionId: string) => {
    setError(null);
    setMsg(null);
    try {
      await apiRequest(`/api/admin/payments/${encodeURIComponent(transactionId)}/verify`, { method: 'POST' });
      setMsg(`Gateway transaction ${transactionId} verified.`);
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification denied or failed');
    }
  };

  const refundPayment = async (p: PaymentTransaction) => {
    setError(null);
    setMsg(null);
    try {
      await apiRequest(`/api/admin/payments/${encodeURIComponent(p.transactionId)}/refund`, {
        method: 'POST',
        body: JSON.stringify({ refundAmount: p.amount, reason: 'Admin authorized full refund' }),
      });
      setMsg(`Refund processed for ${p.transactionId}.`);
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Refund failed');
    }
  };

  const processPayout = async (payoutId: string) => {
    const txnId = payoutTxnInput[payoutId]?.trim() || `NEFT-${Date.now().toString(36).toUpperCase()}`;
    setError(null);
    setMsg(null);
    try {
      await apiRequest(`/api/admin/payouts/${encodeURIComponent(payoutId)}/process`, {
        method: 'POST',
        body: JSON.stringify({ payoutTransactionId: txnId }),
      });
      setMsg(`Payout ${payoutId} settled (${txnId}).`);
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payout settlement failed');
    }
  };

  const exportCsv = async () => {
    const token = getAuthToken();
    const res = await fetch('/api/admin/finance/export', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      setError(errData.error || 'CSV export denied');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `homehelp-financials-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Payments, Earnings & Payouts</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Immutable financial ledger with gateway webhook verification, refunds, commission math, and partner payouts
          </p>
        </div>
        <button
          type="button"
          onClick={() => void exportCsv()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
        >
          <Download className="w-3.5 h-3.5" /> Export Financial CSV
        </button>
      </div>

      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md w-fit">
        <button
          type="button"
          onClick={() => setTab('payments')}
          className={`px-3 py-1.5 text-xs font-medium rounded ${
            tab === 'payments' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          Customer Payments ({payments.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('payouts')}
          className={`px-3 py-1.5 text-xs font-medium rounded ${
            tab === 'payouts' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          Partner Earnings & Payouts ({payouts.length})
        </button>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-800 p-3 rounded-md text-xs">{error}</div>}
      {msg && <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-3 rounded-md text-xs">{msg}</div>}

      {tab === 'payments' ? (
        <div className="space-y-3">
          <div className="bg-white border border-slate-200 rounded-md p-3 flex flex-wrap gap-2.5">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search Transaction ID, Booking ID, Customer ID, Gateway Ref..."
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md w-80"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="">All Payment Statuses</option>
              <option value="CAPTURED">Captured</option>
              <option value="FAILED">Failed</option>
              <option value="REFUNDED">Refunded</option>
              <option value="PARTIALLY_REFUNDED">Partially Refunded</option>
            </select>
          </div>

          <div className="bg-white border border-slate-200 rounded-md overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3.5 py-2.5">Transaction ID</th>
                  <th className="px-3.5 py-2.5">Booking / Customer</th>
                  <th className="px-3.5 py-2.5">Method / Gateway</th>
                  <th className="px-3.5 py-2.5">Gateway Ref</th>
                  <th className="px-3.5 py-2.5 text-right">Amount</th>
                  <th className="px-3.5 py-2.5">Status</th>
                  <th className="px-3.5 py-2.5">Refund</th>
                  <th className="px-3.5 py-2.5">Timestamp</th>
                  <th className="px-3.5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                      Loading payments...
                    </td>
                  </tr>
                ) : payments.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                      No payment transactions recorded yet.
                    </td>
                  </tr>
                ) : (
                  payments.map((p) => (
                    <tr key={p.transactionId} className="hover:bg-slate-50">
                      <td className="px-3.5 py-2.5 font-mono">{p.transactionId}</td>
                      <td className="px-3.5 py-2.5 font-mono">
                        <div>{p.bookingId}</div>
                        <div className="text-[11px] text-slate-500">{p.customerId}</div>
                      </td>
                      <td className="px-3.5 py-2.5">
                        {p.method} · {p.gateway}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono">
                        {p.gatewayReference} {p.webhookVerified ? '(Verified)' : '(Unverified)'}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono tabular-nums font-medium">
                        {formatCurrency(p.amount)}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <StatusLabel value={p.status} />
                      </td>
                      <td className="px-3.5 py-2.5 font-mono tabular-nums">
                        {p.refundStatus} {p.refundAmount > 0 ? `(${formatCurrency(p.refundAmount)})` : ''}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono tabular-nums text-slate-500">
                        {formatDateTime(p.timestamp)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right whitespace-nowrap space-x-2">
                        {!p.webhookVerified && (
                          <button
                            type="button"
                            onClick={() => void verifyPayment(p.transactionId)}
                            className="text-blue-700 hover:underline font-medium"
                          >
                            Verify
                          </button>
                        )}
                        {p.status === 'CAPTURED' && (
                          <button
                            type="button"
                            onClick={() => void refundPayment(p)}
                            className="text-red-700 hover:underline font-medium"
                          >
                            Refund
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-md overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-3.5 py-2.5">Payout ID</th>
                <th className="px-3.5 py-2.5">Partner ID</th>
                <th className="px-3.5 py-2.5">Booking ID</th>
                <th className="px-3.5 py-2.5 text-right">Service Amt</th>
                <th className="px-3.5 py-2.5 text-right">Commission</th>
                <th className="px-3.5 py-2.5 text-right">Deductions</th>
                <th className="px-3.5 py-2.5 text-right">Net Payout</th>
                <th className="px-3.5 py-2.5">Status</th>
                <th className="px-3.5 py-2.5 text-right">Settlement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {payouts.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                    No partner earnings or payouts generated yet. Payouts generate automatically when bookings complete.
                  </td>
                </tr>
              ) : (
                payouts.map((po) => (
                  <tr key={po.payoutId} className="hover:bg-slate-50">
                    <td className="px-3.5 py-2.5 font-mono">{po.payoutId}</td>
                    <td className="px-3.5 py-2.5 font-mono">{po.partnerId}</td>
                    <td className="px-3.5 py-2.5 font-mono">{po.bookingId}</td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">
                      {formatCurrency(po.serviceAmount)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">
                      {formatCurrency(po.platformCommission)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">{formatCurrency(po.deductions)}</td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums font-semibold">
                      {formatCurrency(po.netEarnings)}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <StatusLabel value={po.status} />
                    </td>
                    <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                      {po.status === 'COMPLETED' ? (
                        <span className="font-mono text-slate-600">
                          {po.payoutTransactionId} · {formatDateTime(po.payoutDate)}
                        </span>
                      ) : (
                        <div className="inline-flex items-center gap-1.5">
                          <input
                            type="text"
                            placeholder="Bank/UTR Ref"
                            value={payoutTxnInput[po.payoutId] || ''}
                            onChange={(e) =>
                              setPayoutTxnInput((prev) => ({ ...prev, [po.payoutId]: e.target.value }))
                            }
                            className="px-2 py-1 text-xs border border-slate-300 rounded w-28 font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => void processPayout(po.payoutId)}
                            className="px-2.5 py-1 bg-emerald-700 text-white rounded text-xs font-medium hover:bg-emerald-800"
                          >
                            Settle
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
