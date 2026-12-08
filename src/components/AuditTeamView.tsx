import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest, formatDateTime } from '../lib/api';
import { AdminRole, AdminUser, AuditLog } from '../types';
import { StatusLabel } from './StatusLabel';

const ADMIN_ROLES: AdminRole[] = [
  'SUPER_ADMIN',
  'OPERATIONS_ADMIN',
  'KYC_ADMIN',
  'FINANCE_ADMIN',
  'SUPPORT_ADMIN',
  'VIEWER',
];

export function AuditTeamView({ currentUser, liveTick }: { currentUser: AdminUser; liveTick: number }) {
  const [tab, setTab] = useState<'audit' | 'team'>('audit');
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState('');

  // New admin form
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<AdminRole>('OPERATIONS_ADMIN');

  const load = useCallback(async () => {
    setError(null);
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (roleFilter) params.set('role', roleFilter);
    try {
      const logRes = await apiRequest<{ logs: AuditLog[] }>(`/api/admin/audit-logs?${params.toString()}`);
      setLogs(logRes.logs);
      if (currentUser.role === 'SUPER_ADMIN') {
        const teamRes = await apiRequest<{ admins: AdminUser[] }>('/api/admin/team');
        setAdmins(teamRes.admins);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load audit or team records');
    }
  }, [q, roleFilter, currentUser.role]);

  useEffect(() => {
    void load();
  }, [load, liveTick]);

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMsg(null);
    try {
      await apiRequest('/api/admin/team', {
        method: 'POST',
        body: JSON.stringify({ name, email, password, role }),
      });
      setName('');
      setEmail('');
      setPassword('');
      setMsg(`Created ${role} account.`);
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create admin user');
    }
  };

  const toggleActive = async (a: AdminUser) => {
    setError(null);
    try {
      await apiRequest(`/api/admin/team/${encodeURIComponent(a.adminId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !a.active }),
      });
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-slate-900">Immutable Audit Logs & Admin RBAC</h2>
        <p className="text-xs text-slate-500 mt-0.5">
          SHA-256 hash-chained administrative trail and role-based access control management
        </p>
      </div>

      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md w-fit">
        <button
          type="button"
          onClick={() => setTab('audit')}
          className={`px-3 py-1.5 text-xs font-medium rounded ${
            tab === 'audit' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          Audit Logs ({logs.length})
        </button>
        {currentUser.role === 'SUPER_ADMIN' && (
          <button
            type="button"
            onClick={() => setTab('team')}
            className={`px-3 py-1.5 text-xs font-medium rounded ${
              tab === 'team' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Admin Team & RBAC ({admins.length})
          </button>
        )}
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-800 p-3 rounded-md text-xs">{error}</div>}
      {msg && <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-3 rounded-md text-xs">{msg}</div>}

      {tab === 'audit' ? (
        <div className="space-y-3">
          <div className="bg-white border border-slate-200 rounded-md p-3 flex flex-wrap gap-2.5">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search action, admin email, summary, resource ID..."
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md w-80"
            />
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value="">All Roles</option>
              {ADMIN_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div className="bg-white border border-slate-200 rounded-md overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3.5 py-2.5">Timestamp</th>
                  <th className="px-3.5 py-2.5">Administrator</th>
                  <th className="px-3.5 py-2.5">Action</th>
                  <th className="px-3.5 py-2.5">Resource</th>
                  <th className="px-3.5 py-2.5">Summary</th>
                  <th className="px-3.5 py-2.5">Hash Chain</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      No audit records match your filters.
                    </td>
                  </tr>
                ) : (
                  logs.map((l) => (
                    <tr key={l.auditId} className="hover:bg-slate-50">
                      <td className="px-3.5 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-500">
                        {formatDateTime(l.timestamp)}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="font-medium">{l.adminEmail}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {l.adminRole} · {l.ipAddress}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 font-mono font-medium text-slate-900">{l.action}</td>
                      <td className="px-3.5 py-2.5 font-mono">
                        {l.resourceType}: {l.resourceId}
                      </td>
                      <td className="px-3.5 py-2.5 max-w-md">{l.summary}</td>
                      <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-500">
                        {l.immutableHash.slice(0, 12)}…
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3.5 py-2.5">Admin</th>
                  <th className="px-3.5 py-2.5">Role</th>
                  <th className="px-3.5 py-2.5">Status</th>
                  <th className="px-3.5 py-2.5">Last Login</th>
                  <th className="px-3.5 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {admins.map((a) => (
                  <tr key={a.adminId}>
                    <td className="px-3.5 py-2.5">
                      <div className="font-medium">{a.name}</div>
                      <div className="text-[11px] text-slate-500 font-mono">{a.email}</div>
                    </td>
                    <td className="px-3.5 py-2.5 font-mono">{a.role}</td>
                    <td className="px-3.5 py-2.5">
                      <StatusLabel value={a.active ? 'ACTIVE' : 'SUSPENDED'} />
                    </td>
                    <td className="px-3.5 py-2.5 font-mono tabular-nums text-slate-500">
                      {formatDateTime(a.lastLoginAt)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      {a.adminId !== currentUser.adminId && (
                        <button
                          type="button"
                          onClick={() => void toggleActive(a)}
                          className="text-blue-700 hover:underline font-medium"
                        >
                          {a.active ? 'Deactivate' : 'Activate'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-4 space-y-3 text-xs">
            <h3 className="text-sm font-semibold text-slate-900">Create Role-Restricted Administrator</h3>
            <form onSubmit={handleCreateAdmin} className="space-y-2.5">
              <div>
                <label className="block text-slate-600 mb-1">Full Name</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Initial Password (8+ chars)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">Assigned Role</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as AdminRole)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                >
                  {ADMIN_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className="w-full py-2 bg-blue-700 text-white rounded font-medium hover:bg-blue-800">
                Create Administrator
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
