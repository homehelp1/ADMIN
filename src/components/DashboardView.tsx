import { useCallback, useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Bell, Check, RefreshCw } from 'lucide-react';
import { apiRequest, formatCurrency, formatDateTime } from '../lib/api';
import { AdminNotification, AuditLog } from '../types';

interface DashboardData {
  stats: {
    totalCustomers: number;
    totalPartners: number;
    approvedPartners: number;
    pendingKyc: number;
    rejectedPartners: number;
    suspendedPartners: number;
    onlinePartners: number;
    offlinePartners: number;
    workingPartners: number;
    activeBookings: number;
    completedBookings: number;
    cancelledBookings: number;
    totalRevenue: number;
    platformCommission: number;
    partnerEarnings: number;
    pendingPartnerPayouts: number;
    customerComplaints: number;
  };
  dailySeries: Array<{ date: string; bookings: number; completed: number; revenue: number }>;
  categoryBreakdown: Array<{ category: string; count: number; revenue: number }>;
  notifications: AdminNotification[];
  recentAudit: AuditLog[];
}

interface DashboardViewProps {
  onOpenGateway: () => void;
  onNavigate: (tab: string) => void;
  liveTick: number;
}

export function DashboardView({ onOpenGateway, onNavigate, liveTick }: DashboardViewProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await apiRequest<DashboardData>('/api/admin/dashboard');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, liveTick]);

  const markRead = async (id: string) => {
    await apiRequest(`/api/admin/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' });
    void load();
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="h-20 bg-white border border-slate-200 rounded-md animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-red-50 border border-red-200 text-red-800 p-4 rounded-md text-sm">
        {error || 'Dashboard data unavailable'}
      </div>
    );
  }

  const s = data.stats;
  const kpiCards = [
    { label: 'Total Customers', value: s.totalCustomers, tab: 'customers' },
    { label: 'Registered Partners', value: s.totalPartners, tab: 'partners' },
    { label: 'Approved Partners', value: s.approvedPartners, tab: 'partners' },
    { label: 'Pending KYC', value: s.pendingKyc, tab: 'kyc', warn: s.pendingKyc > 0 },
    { label: 'Rejected Partners', value: s.rejectedPartners, tab: 'partners' },
    { label: 'Suspended Partners', value: s.suspendedPartners, tab: 'partners' },
    { label: 'Online Partners', value: s.onlinePartners, tab: 'tracking', good: s.onlinePartners > 0 },
    { label: 'Offline Partners', value: s.offlinePartners, tab: 'partners' },
    { label: 'Currently Working', value: s.workingPartners, tab: 'tracking', good: s.workingPartners > 0 },
    { label: 'Active Bookings', value: s.activeBookings, tab: 'bookings' },
    { label: 'Completed Bookings', value: s.completedBookings, tab: 'bookings' },
    { label: 'Cancelled Bookings', value: s.cancelledBookings, tab: 'bookings' },
    { label: 'Open Complaints', value: s.customerComplaints, tab: 'complaints', danger: s.customerComplaints > 0 },
  ];

  const financialCards = [
    { label: 'Total Revenue', value: formatCurrency(s.totalRevenue), tab: 'finance' },
    { label: 'Platform Commission', value: formatCurrency(s.platformCommission), tab: 'finance' },
    { label: 'Partner Earnings', value: formatCurrency(s.partnerEarnings), tab: 'finance' },
    { label: 'Pending Partner Payouts', value: formatCurrency(s.pendingPartnerPayouts), tab: 'finance' },
  ];

  const isEmpty = s.totalPartners === 0 && s.totalCustomers === 0 && s.activeBookings === 0 && s.completedBookings === 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Operations Control Overview</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Live database metrics across partners, bookings, KYC compliance, and financial settlement
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={onOpenGateway}
            className="px-3 py-1.5 text-xs font-medium bg-blue-700 text-white rounded-md hover:bg-blue-800 whitespace-nowrap"
          >
            App Integration Gateway
          </button>
        </div>
      </div>

      {isEmpty && (
        <div className="bg-white border border-slate-200 rounded-md p-6">
          <h3 className="text-sm font-semibold text-slate-900">Database Connected — Ready for Live App Traffic</h3>
          <p className="text-xs text-slate-600 mt-1 max-w-2xl leading-relaxed">
            No fabricated sample records are preloaded. Connect your HOMEHELP Customer App and Partner App to this backend, or open the{' '}
            <button type="button" onClick={onOpenGateway} className="text-blue-700 font-medium underline">
              App Integration Gateway
            </button>{' '}
            to execute live partner registrations, KYC uploads, GPS location updates, bookings, payments, and complaints.
          </p>
        </div>
      )}

      {/* Financial Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {financialCards.map((fc) => (
          <button
            key={fc.label}
            type="button"
            onClick={() => onNavigate(fc.tab)}
            className="text-left bg-white border border-slate-200 hover:border-slate-300 rounded-md p-4 transition-colors"
          >
            <div className="text-xs text-slate-500 font-medium">{fc.label}</div>
            <div className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-1">{fc.value}</div>
          </button>
        ))}
      </div>

      {/* Operational KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-7 gap-3">
        {kpiCards.map((k) => (
          <button
            key={k.label}
            type="button"
            onClick={() => onNavigate(k.tab)}
            className="text-left bg-white border border-slate-200 hover:border-slate-300 rounded-md p-3.5 transition-colors"
          >
            <div className="text-[11px] text-slate-500 font-medium truncate">{k.label}</div>
            <div
              className={`text-lg font-bold font-mono tabular-nums mt-1 ${
                k.danger ? 'text-red-700' : k.warn ? 'text-amber-700' : k.good ? 'text-emerald-700' : 'text-slate-900'
              }`}
            >
              {k.value}
            </div>
          </button>
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900">Booking Volume & Revenue</h3>
            <span className="text-xs text-slate-500">Last 14 active days</span>
          </div>
          {data.dailySeries.length === 0 ? (
            <div className="h-60 flex items-center justify-center text-xs text-slate-400">
              Booking time-series will appear once bookings are created.
            </div>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.dailySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip />
                  <Area type="monotone" dataKey="bookings" stroke="#1d4ed8" fill="#dbeafe" name="Total Bookings" />
                  <Area type="monotone" dataKey="completed" stroke="#15803d" fill="#dcfce7" name="Completed" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900">Services by Category</h3>
            <span className="text-xs text-slate-500">Live booking distribution</span>
          </div>
          {data.categoryBreakdown.length === 0 ? (
            <div className="h-60 flex items-center justify-center text-xs text-slate-400">
              Category breakdown will populate from recorded bookings.
            </div>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.categoryBreakdown}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="category" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#0f172a" name="Bookings" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Real-time Notifications & Recent Audit Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-md">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-slate-500" />
              <h3 className="text-sm font-semibold text-slate-900">Real-Time Alerts</h3>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500">{data.notifications.length}</span>
          </div>
          <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {data.notifications.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">No alerts yet.</div>
            ) : (
              data.notifications.map((n) => (
                <div key={n.notificationId} className="px-4 py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900">{n.title}</div>
                    <div className="text-xs text-slate-600 mt-0.5">{n.message}</div>
                    <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-1">
                      {n.resourceId} · {formatDateTime(n.createdAt)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void markRead(n.notificationId)}
                    className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded shrink-0"
                    title="Acknowledge notification"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-md">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Recent Administrative Activity</h3>
            <button
              type="button"
              onClick={() => onNavigate('audit')}
              className="text-xs text-blue-700 hover:underline font-medium"
            >
              View Audit Logs
            </button>
          </div>
          <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {data.recentAudit.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">No administrative actions recorded yet.</div>
            ) : (
              data.recentAudit.map((a) => (
                <div key={a.auditId} className="px-4 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-900">{a.action}</span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400">
                      {formatDateTime(a.timestamp)}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">{a.summary}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {a.adminEmail} · {a.adminRole}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
