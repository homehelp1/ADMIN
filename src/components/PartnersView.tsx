import { useCallback, useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { apiRequest, formatCurrency, formatDateTime } from '../lib/api';
import { Partner } from '../types';
import { StatusLabel } from './StatusLabel';

interface PartnersViewProps {
  onOpenPartner360: (partnerId: string) => void;
  liveTick: number;
}

export function PartnersView({ onOpenPartner360, liveTick }: PartnersViewProps) {
  const [partners, setPartners] = useState<Partner[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [kycStatus, setKycStatus] = useState('');
  const [accountStatus, setAccountStatus] = useState('');
  const [onlineStatus, setOnlineStatus] = useState('');

  const load = useCallback(async () => {
    setError(null);
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (kycStatus) params.set('kycStatus', kycStatus);
    if (accountStatus) params.set('accountStatus', accountStatus);
    if (onlineStatus) params.set('onlineStatus', onlineStatus);
    try {
      const res = await apiRequest<{ partners: Partner[] }>(`/api/admin/partners?${params.toString()}`);
      setPartners(res.partners);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load partners');
    } finally {
      setLoading(false);
    }
  }, [q, kycStatus, accountStatus, onlineStatus]);

  useEffect(() => {
    void load();
  }, [load, liveTick]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Partner Management</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Click any partner row to inspect their complete 13-tab Partner 360° profile
          </p>
        </div>
        <div className="text-xs font-mono tabular-nums text-slate-600">{partners.length} Partners</div>
      </div>

      <div className="bg-white border border-slate-200 rounded-md p-3 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search Partner ID, name, mobile, email, or city..."
            className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <select
          value={kycStatus}
          onChange={(e) => setKycStatus(e.target.value)}
          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
        >
          <option value="">All KYC Statuses</option>
          <option value="PENDING">Pending</option>
          <option value="UNDER_REVIEW">Under Review</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
          <option value="RESUBMISSION_REQUIRED">Resubmission Required</option>
        </select>
        <select
          value={accountStatus}
          onChange={(e) => setAccountStatus(e.target.value)}
          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
        >
          <option value="">All Account Statuses</option>
          <option value="PENDING_APPROVAL">Pending Approval</option>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
          <option value="REJECTED">Rejected</option>
        </select>
        <select
          value={onlineStatus}
          onChange={(e) => setOnlineStatus(e.target.value)}
          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
        >
          <option value="">All Availability</option>
          <option value="ONLINE">Online</option>
          <option value="WORKING">Working</option>
          <option value="OFFLINE">Offline</option>
        </select>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-800 p-3 rounded-md text-xs">{error}</div>}

      <div className="bg-white border border-slate-200 rounded-md overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
            <tr>
              <th className="px-4 py-2.5">Partner ID</th>
              <th className="px-4 py-2.5">Full Name</th>
              <th className="px-4 py-2.5">City & Area</th>
              <th className="px-4 py-2.5">Categories</th>
              <th className="px-4 py-2.5">KYC</th>
              <th className="px-4 py-2.5">Account</th>
              <th className="px-4 py-2.5">Availability</th>
              <th className="px-4 py-2.5 text-right">Jobs</th>
              <th className="px-4 py-2.5 text-right">Rating</th>
              <th className="px-4 py-2.5 text-right">Earnings</th>
              <th className="px-4 py-2.5">Registered</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={11} className="px-4 py-8 text-center text-slate-400">
                  Loading partners...
                </td>
              </tr>
            ) : partners.length === 0 ? (
              <tr>
                <td colSpan={11} className="px-4 py-8 text-center text-slate-400">
                  No registered partners found. Partners registering via the Partner App appear here automatically.
                </td>
              </tr>
            ) : (
              partners.map((p) => (
                <tr
                  key={p.partnerId}
                  onClick={() => onOpenPartner360(p.partnerId)}
                  className="hover:bg-slate-50 cursor-pointer transition-colors"
                >
                  <td className="px-4 py-2.5 font-mono text-blue-700 font-medium whitespace-nowrap">{p.partnerId}</td>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-slate-900">{p.fullName}</div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      {p.mobile} · {p.email}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <div>{p.city}</div>
                    <div className="text-[11px] text-slate-500">{p.serviceArea}</div>
                  </td>
                  <td className="px-4 py-2.5 max-w-[180px] truncate">{p.categories.join(', ')}</td>
                  <td className="px-4 py-2.5">
                    <StatusLabel value={p.kycStatus} />
                  </td>
                  <td className="px-4 py-2.5">
                    <StatusLabel value={p.accountStatus} />
                  </td>
                  <td className="px-4 py-2.5">
                    <StatusLabel value={p.onlineStatus} />
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                    {p.totalCompletedJobs}/{p.totalCancelledJobs}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                    {p.ratingAvg ? p.ratingAvg.toFixed(1) : '—'}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatCurrency(p.totalEarnings)}</td>
                  <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                    {formatDateTime(p.registrationDate)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
