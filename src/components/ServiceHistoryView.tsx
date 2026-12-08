import { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiRequest, formatCurrency, formatDateTime } from '../lib/api';
import { Booking } from '../types';
import { StatusLabel } from './StatusLabel';

interface ServiceHistoryResponse {
  summary: {
    totalRecords: number;
    totalCompleted: number;
    rejectedCount: number;
    cancelledCount: number;
    disputedCount: number;
    repeatCustomersCount: number;
    avgRating: number;
  };
  byCategory: Array<{ category: string; completed: number; cancelled: number; disputed: number; revenue: number }>;
  monthlyActivity: Array<{ month: string; count: number; revenue: number }>;
  dailyActivity: Array<{ day: string; count: number }>;
  records: Booking[];
}

export function ServiceHistoryView({
  onPreviewMedia,
  liveTick,
}: {
  onPreviewMedia: (fileId: string) => void;
  liveTick: number;
}) {
  const [data, setData] = useState<ServiceHistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [partnerId, setPartnerId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const load = useCallback(async () => {
    setError(null);
    const params = new URLSearchParams();
    if (partnerId) params.set('partnerId', partnerId);
    if (customerId) params.set('customerId', customerId);
    if (category) params.set('category', category);
    if (status) params.set('status', status);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    try {
      const res = await apiRequest<ServiceHistoryResponse>(`/api/admin/services/history?${params.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load service history');
    } finally {
      setLoading(false);
    }
  }, [partnerId, customerId, category, status, from, to]);

  useEffect(() => {
    void load();
  }, [load, liveTick]);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-slate-900">Service History & Performance Analytics</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Track completed services, category breakdowns, repeat customers, ratings, cancellations, disputes, and completion evidence
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-md p-3 flex flex-wrap items-center gap-2.5 text-xs">
        <input
          value={partnerId}
          onChange={(e) => setPartnerId(e.target.value)}
          placeholder="Partner ID"
          className="px-2.5 py-1.5 border border-slate-300 rounded w-36"
        />
        <input
          value={customerId}
          onChange={(e) => setCustomerId(e.target.value)}
          placeholder="Customer ID"
          className="px-2.5 py-1.5 border border-slate-300 rounded w-36"
        />
        <input
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          placeholder="Category (e.g. Plumbing)"
          className="px-2.5 py-1.5 border border-slate-300 rounded w-44"
        />
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="px-2.5 py-1.5 border border-slate-300 rounded bg-white"
        >
          <option value="">All Statuses</option>
          <option value="COMPLETED">Completed</option>
          <option value="CANCELLED">Cancelled</option>
          <option value="REJECTED">Rejected</option>
          <option value="DISPUTED">Disputed</option>
        </select>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="px-2 py-1.5 border border-slate-300 rounded" />
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="px-2 py-1.5 border border-slate-300 rounded" />
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-800 p-3 rounded-md text-xs">{error}</div>}

      {loading || !data ? (
        <div className="text-xs text-slate-400">Loading service history...</div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="bg-white border border-slate-200 rounded-md p-3.5">
              <div className="text-[11px] text-slate-500">Total Completed</div>
              <div className="text-lg font-bold font-mono tabular-nums mt-0.5 text-emerald-700">
                {data.summary.totalCompleted}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-md p-3.5">
              <div className="text-[11px] text-slate-500">Repeat Customers</div>
              <div className="text-lg font-bold font-mono tabular-nums mt-0.5">{data.summary.repeatCustomersCount}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-md p-3.5">
              <div className="text-[11px] text-slate-500">Average Rating</div>
              <div className="text-lg font-bold font-mono tabular-nums mt-0.5">
                {data.summary.avgRating ? `${data.summary.avgRating} / 5` : '—'}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-md p-3.5">
              <div className="text-[11px] text-slate-500">Rejected</div>
              <div className="text-lg font-bold font-mono tabular-nums mt-0.5">{data.summary.rejectedCount}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-md p-3.5">
              <div className="text-[11px] text-slate-500">Cancelled</div>
              <div className="text-lg font-bold font-mono tabular-nums mt-0.5 text-red-700">
                {data.summary.cancelledCount}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-md p-3.5">
              <div className="text-[11px] text-slate-500">Disputed</div>
              <div className="text-lg font-bold font-mono tabular-nums mt-0.5 text-red-700">
                {data.summary.disputedCount}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-md p-4">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">Monthly Service Activity</h3>
              {data.monthlyActivity.length === 0 ? (
                <div className="h-52 flex items-center justify-center text-xs text-slate-400">No monthly data yet.</div>
              ) : (
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.monthlyActivity}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#1d4ed8" name="Services" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-md p-4">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">Daily Work Activity</h3>
              {data.dailyActivity.length === 0 ? (
                <div className="h-52 flex items-center justify-center text-xs text-slate-400">No daily data yet.</div>
              ) : (
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.dailyActivity}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#0f172a" name="Daily Jobs" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-md overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3.5 py-2.5">Booking ID</th>
                  <th className="px-3.5 py-2.5">Category</th>
                  <th className="px-3.5 py-2.5">Partner</th>
                  <th className="px-3.5 py-2.5">Customer</th>
                  <th className="px-3.5 py-2.5">Status</th>
                  <th className="px-3.5 py-2.5 text-right">Amount</th>
                  <th className="px-3.5 py-2.5">Rating & Feedback</th>
                  <th className="px-3.5 py-2.5">Completion Evidence</th>
                  <th className="px-3.5 py-2.5">Completed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.records.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                      No service history records match your filters.
                    </td>
                  </tr>
                ) : (
                  data.records.map((r) => (
                    <tr key={r.bookingId} className="hover:bg-slate-50">
                      <td className="px-3.5 py-2.5 font-mono">{r.bookingId}</td>
                      <td className="px-3.5 py-2.5 font-medium">{r.serviceCategory}</td>
                      <td className="px-3.5 py-2.5 font-mono">{r.partnerId || '—'}</td>
                      <td className="px-3.5 py-2.5 font-mono">{r.customerId}</td>
                      <td className="px-3.5 py-2.5">
                        <StatusLabel value={r.status} />
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">{formatCurrency(r.totalAmount)}</td>
                      <td className="px-3.5 py-2.5 max-w-[220px]">
                        {r.customerRating ? `${r.customerRating}/5 · ${r.customerFeedback || ''}` : '—'}
                      </td>
                      <td className="px-3.5 py-2.5">
                        {r.completionMediaIds.length === 0 ? (
                          <span className="text-slate-400">None</span>
                        ) : (
                          <div className="flex gap-1.5">
                            {r.completionMediaIds.map((mid, i) => (
                              <button
                                key={mid}
                                type="button"
                                onClick={() => onPreviewMedia(mid)}
                                className="text-blue-700 hover:underline font-medium"
                              >
                                Proof {i + 1}
                              </button>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono tabular-nums text-slate-500">
                        {formatDateTime(r.completedAt || r.bookingDate)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
