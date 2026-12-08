import { useCallback, useEffect, useState } from 'react';
import { apiRequest, formatDateTime } from '../lib/api';
import { Complaint } from '../types';
import { StatusLabel } from './StatusLabel';

interface ComplaintsViewProps {
  onPreviewMedia: (fileId: string) => void;
  liveTick: number;
}

export function ComplaintsView({ onPreviewMedia, liveTick }: ComplaintsViewProps) {
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [selected, setSelected] = useState<Complaint | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState('');
  const [q, setQ] = useState('');
  const [nextStatus, setNextStatus] = useState<Complaint['status']>('INVESTIGATING');
  const [refundStatus, setRefundStatus] = useState<Complaint['refundStatus']>('NONE');
  const [resolutionRemarks, setResolutionRemarks] = useState('');
  const [internalNote, setInternalNote] = useState('');

  const load = useCallback(async () => {
    setError(null);
    const params = new URLSearchParams();
    if (statusFilter) params.set('status', statusFilter);
    if (q) params.set('q', q);
    try {
      const res = await apiRequest<{ complaints: Complaint[] }>(`/api/admin/complaints?${params.toString()}`);
      setComplaints(res.complaints);
      if (selected) {
        const refreshed = res.complaints.find((c) => c.complaintId === selected.complaintId) || null;
        setSelected(refreshed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load complaints');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, q, selected]);

  useEffect(() => {
    void load();
  }, [load, liveTick]);

  const updateComplaint = async (assignToSelf = false) => {
    if (!selected) return;
    setError(null);
    try {
      await apiRequest(`/api/admin/complaints/${encodeURIComponent(selected.complaintId)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          refundStatus,
          resolutionRemarks: resolutionRemarks.trim() || undefined,
          assignToSelf,
          internalNote: internalNote.trim() || undefined,
        }),
      });
      setInternalNote('');
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Complaint update denied or failed');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Complaints & Disputes</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Investigate customer complaints, inspect uploaded evidence, escalate disputes, and authorize resolutions
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-slate-600">{complaints.length} Cases</span>
      </div>

      <div className="bg-white border border-slate-200 rounded-md p-3 flex flex-wrap gap-2.5">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search Complaint ID, Booking ID, Customer ID, Partner ID..."
          className="px-3 py-1.5 text-xs border border-slate-300 rounded-md w-80"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
        >
          <option value="">All Statuses</option>
          <option value="OPEN">Open</option>
          <option value="INVESTIGATING">Investigating</option>
          <option value="EVIDENCE_REQUESTED">Evidence Requested</option>
          <option value="ESCALATED">Escalated</option>
          <option value="RESOLVED">Resolved</option>
          <option value="DISMISSED">Dismissed</option>
        </select>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-800 p-3 rounded-md text-xs">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-3.5 py-2.5">Complaint ID</th>
                <th className="px-3.5 py-2.5">Category</th>
                <th className="px-3.5 py-2.5">Parties / Booking</th>
                <th className="px-3.5 py-2.5">Status</th>
                <th className="px-3.5 py-2.5">Assigned Admin</th>
                <th className="px-3.5 py-2.5">Opened</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    Loading complaints...
                  </td>
                </tr>
              ) : complaints.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    No customer complaints recorded.
                  </td>
                </tr>
              ) : (
                complaints.map((c) => (
                  <tr
                    key={c.complaintId}
                    onClick={() => {
                      setSelected(c);
                      setNextStatus(c.status);
                      setRefundStatus(c.refundStatus);
                      setResolutionRemarks(c.resolutionRemarks || '');
                    }}
                    className={`cursor-pointer transition-colors ${
                      selected?.complaintId === c.complaintId ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="px-3.5 py-2.5 font-mono text-blue-700 font-medium">{c.complaintId}</td>
                    <td className="px-3.5 py-2.5 font-medium">{c.category}</td>
                    <td className="px-3.5 py-2.5 font-mono">
                      <div>Booking {c.bookingId}</div>
                      <div className="text-[11px] text-slate-500">
                        C: {c.customerId} {c.partnerId ? `· P: ${c.partnerId}` : ''}
                      </div>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <StatusLabel value={c.status} />
                    </td>
                    <td className="px-3.5 py-2.5">{c.assignedAdminName || 'Unassigned'}</td>
                    <td className="px-3.5 py-2.5 font-mono tabular-nums text-slate-500">{formatDateTime(c.createdAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-4 space-y-4 text-xs">
          {!selected ? (
            <div className="py-12 text-center text-slate-400">
              Select a complaint to inspect evidence, add notes, escalate, or resolve.
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between pb-3 border-b border-slate-200">
                <div>
                  <div className="text-sm font-semibold text-slate-900 font-mono">
                    {selected.complaintId} · {selected.category}
                  </div>
                  <div className="text-slate-500 font-mono mt-0.5">
                    Booking {selected.bookingId} · Customer {selected.customerId}
                  </div>
                </div>
                <StatusLabel value={selected.status} />
              </div>

              <p className="text-slate-700 leading-relaxed">{selected.description}</p>

              {selected.evidenceMediaIds.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {selected.evidenceMediaIds.map((mid, i) => (
                    <button
                      key={mid}
                      type="button"
                      onClick={() => onPreviewMedia(mid)}
                      className="px-2.5 py-1 bg-slate-100 border border-slate-200 rounded text-blue-700 font-medium hover:bg-slate-200"
                    >
                      Inspect Evidence {i + 1}
                    </button>
                  ))}
                </div>
              )}

              <div className="space-y-2.5 pt-3 border-t border-slate-200">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-slate-600 mb-1">Resolution Status</label>
                    <select
                      value={nextStatus}
                      onChange={(e) => setNextStatus(e.target.value as Complaint['status'])}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                    >
                      <option value="OPEN">Open</option>
                      <option value="INVESTIGATING">Investigating</option>
                      <option value="EVIDENCE_REQUESTED">Evidence Requested</option>
                      <option value="ESCALATED">Escalated</option>
                      <option value="RESOLVED">Resolved</option>
                      <option value="DISMISSED">Dismissed</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">Refund Status</label>
                    <select
                      value={refundStatus}
                      onChange={(e) => setRefundStatus(e.target.value as Complaint['refundStatus'])}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                    >
                      <option value="NONE">None</option>
                      <option value="REQUESTED">Requested</option>
                      <option value="PROCESSED">Processed</option>
                      <option value="REJECTED">Rejected</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Resolution Remarks</label>
                  <input
                    value={resolutionRemarks}
                    onChange={(e) => setResolutionRemarks(e.target.value)}
                    placeholder="Official resolution outcome..."
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">Internal Investigation Note</label>
                  <input
                    value={internalNote}
                    onChange={(e) => setInternalNote(e.target.value)}
                    placeholder="Add internal note..."
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void updateComplaint(true)}
                    className="px-3 py-1.5 bg-slate-900 text-white rounded font-medium hover:bg-slate-800"
                  >
                    Assign to Me & Save
                  </button>
                  <button
                    type="button"
                    onClick={() => void updateComplaint(false)}
                    className="px-3 py-1.5 bg-blue-700 text-white rounded font-medium hover:bg-blue-800"
                  >
                    Save Changes
                  </button>
                </div>
              </div>

              {selected.internalNotes.length > 0 && (
                <div className="pt-3 border-t border-slate-200 space-y-1.5 max-h-40 overflow-y-auto">
                  <div className="font-semibold text-slate-800">Internal Notes</div>
                  {selected.internalNotes.map((n) => (
                    <div key={n.noteId} className="p-2 bg-slate-50 border border-slate-200 rounded">
                      <div className="flex justify-between text-[11px] text-slate-500">
                        <strong>{n.authorName}</strong>
                        <span className="font-mono">{formatDateTime(n.createdAt)}</span>
                      </div>
                      <p className="text-slate-700 mt-0.5">{n.note}</p>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
