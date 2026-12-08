import { useCallback, useEffect, useState } from 'react';
import { apiRequest, formatCurrency, formatDateTime } from '../lib/api';
import { Booking, BookingStatus, Partner } from '../types';
import { StatusLabel } from './StatusLabel';

const BOOKING_STATUSES: BookingStatus[] = [
  'REQUESTED',
  'ASSIGNED',
  'ACCEPTED',
  'REJECTED',
  'ARRIVING',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
  'DISPUTED',
];

interface BookingsViewProps {
  onPreviewMedia: (fileId: string) => void;
  onOpenPartner360: (partnerId: string) => void;
  liveTick: number;
}

export function BookingsView({ onPreviewMedia, onOpenPartner360, liveTick }: BookingsViewProps) {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [assignPartnerId, setAssignPartnerId] = useState('');
  const [nextStatus, setNextStatus] = useState<BookingStatus>('ASSIGNED');
  const [statusNote, setStatusNote] = useState('');

  const load = useCallback(async () => {
    setError(null);
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (statusFilter) params.set('status', statusFilter);
    try {
      const [bRes, pRes] = await Promise.all([
        apiRequest<{ bookings: Booking[] }>(`/api/admin/bookings?${params.toString()}`),
        apiRequest<{ partners: Partner[] }>('/api/admin/partners?accountStatus=ACTIVE'),
      ]);
      setBookings(bRes.bookings);
      setPartners(pRes.partners);
      if (selectedBooking) {
        const updated = bRes.bookings.find((b) => b.bookingId === selectedBooking.bookingId) || null;
        setSelectedBooking(updated);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load bookings');
    } finally {
      setLoading(false);
    }
  }, [q, statusFilter, selectedBooking]);

  useEffect(() => {
    void load();
  }, [load, liveTick]);

  const handleAssign = async () => {
    if (!selectedBooking || !assignPartnerId) return;
    setError(null);
    try {
      await apiRequest(`/api/admin/bookings/${encodeURIComponent(selectedBooking.bookingId)}/assign`, {
        method: 'POST',
        body: JSON.stringify({ partnerId: assignPartnerId, note: statusNote || undefined }),
      });
      setStatusNote('');
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assignment failed');
    }
  };

  const handleStatusUpdate = async () => {
    if (!selectedBooking) return;
    setError(null);
    try {
      await apiRequest(`/api/admin/bookings/${encodeURIComponent(selectedBooking.bookingId)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          note: statusNote || undefined,
          cancellationReason: nextStatus === 'CANCELLED' ? statusNote || 'Cancelled by admin' : undefined,
        }),
      });
      setStatusNote('');
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Booking Management & Work History</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Monitor booking lifecycle, assign or reassign eligible partners, inspect voice/photo/video evidence, and review timelines
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-slate-600">{bookings.length} Bookings</span>
      </div>

      <div className="bg-white border border-slate-200 rounded-md p-3 flex flex-wrap items-center gap-2.5">
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search Booking ID, Customer ID, Partner ID, category..."
          className="px-3 py-1.5 text-xs border border-slate-300 rounded-md w-72"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
        >
          <option value="">All Lifecycle Statuses</option>
          {BOOKING_STATUSES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-800 p-3 rounded-md text-xs">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-3.5 py-2.5">Booking ID</th>
                <th className="px-3.5 py-2.5">Category & Location</th>
                <th className="px-3.5 py-2.5">Customer</th>
                <th className="px-3.5 py-2.5">Partner</th>
                <th className="px-3.5 py-2.5 text-right">Amount</th>
                <th className="px-3.5 py-2.5">Status</th>
                <th className="px-3.5 py-2.5">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    Loading bookings...
                  </td>
                </tr>
              ) : bookings.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    No bookings recorded yet.
                  </td>
                </tr>
              ) : (
                bookings.map((b) => (
                  <tr
                    key={b.bookingId}
                    onClick={() => {
                      setSelectedBooking(b);
                      setNextStatus(b.status);
                      setAssignPartnerId(b.partnerId || '');
                    }}
                    className={`cursor-pointer transition-colors ${
                      selectedBooking?.bookingId === b.bookingId ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="px-3.5 py-2.5 font-mono font-medium text-blue-700">{b.bookingId}</td>
                    <td className="px-3.5 py-2.5">
                      <div className="font-medium text-slate-900">{b.serviceCategory}</div>
                      <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                        {b.serviceLocation.city} · {b.serviceLocation.address}
                      </div>
                    </td>
                    <td className="px-3.5 py-2.5 font-mono">{b.customerId}</td>
                    <td className="px-3.5 py-2.5 font-mono">{b.partnerId || 'Unassigned'}</td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">{formatCurrency(b.totalAmount)}</td>
                    <td className="px-3.5 py-2.5">
                      <StatusLabel value={b.status} />
                    </td>
                    <td className="px-3.5 py-2.5 font-mono tabular-nums text-slate-500">
                      {formatDateTime(b.bookingDate)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Booking Inspector & Lifecycle Controls */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-4 space-y-4">
          {!selectedBooking ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Select a booking to inspect requirements, media/voice evidence, timeline, and partner assignment.
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-200">
                <div>
                  <div className="text-sm font-semibold text-slate-900 font-mono">
                    {selectedBooking.bookingId} · {selectedBooking.serviceCategory}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Customer {selectedBooking.customerId}
                    {selectedBooking.partnerId && (
                      <>
                        {' · '}
                        <button
                          type="button"
                          onClick={() => onOpenPartner360(selectedBooking.partnerId!)}
                          className="text-blue-700 hover:underline font-mono"
                        >
                          Partner {selectedBooking.partnerId}
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <StatusLabel value={selectedBooking.status} />
              </div>

              <div className="text-xs space-y-2">
                <div>
                  <span className="font-semibold text-slate-700">Requirements: </span>
                  <span className="text-slate-600">{selectedBooking.requirements}</span>
                </div>
                <div className="font-mono tabular-nums text-[11px] text-slate-600">
                  Location: {selectedBooking.serviceLocation.address}, {selectedBooking.serviceLocation.city} (
                  {selectedBooking.serviceLocation.lat.toFixed(4)}, {selectedBooking.serviceLocation.lng.toFixed(4)})
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1 font-mono tabular-nums">
                  <div className="p-2 bg-slate-50 border border-slate-200 rounded">
                    <div className="text-[10px] text-slate-500 font-sans">Total</div>
                    <div className="font-semibold">{formatCurrency(selectedBooking.totalAmount)}</div>
                  </div>
                  <div className="p-2 bg-slate-50 border border-slate-200 rounded">
                    <div className="text-[10px] text-slate-500 font-sans">Commission</div>
                    <div className="font-semibold">{formatCurrency(selectedBooking.platformCommission)}</div>
                  </div>
                  <div className="p-2 bg-slate-50 border border-slate-200 rounded">
                    <div className="text-[10px] text-slate-500 font-sans">Partner Net</div>
                    <div className="font-semibold">{formatCurrency(selectedBooking.partnerEarnings)}</div>
                  </div>
                </div>
              </div>

              {(selectedBooking.voiceMediaId ||
                selectedBooking.mediaIds.length > 0 ||
                selectedBooking.completionMediaIds.length > 0) && (
                <div className="pt-2 border-t border-slate-200 space-y-1.5 text-xs">
                  <div className="font-semibold text-slate-800">Attached Media & Evidence</div>
                  <div className="flex flex-wrap gap-2">
                    {selectedBooking.voiceMediaId && (
                      <button
                        type="button"
                        onClick={() => onPreviewMedia(selectedBooking.voiceMediaId!)}
                        className="px-2.5 py-1 bg-blue-50 border border-blue-200 text-blue-800 rounded hover:bg-blue-100"
                      >
                        Play Voice Request
                      </button>
                    )}
                    {selectedBooking.mediaIds.map((mid, i) => (
                      <button
                        key={mid}
                        type="button"
                        onClick={() => onPreviewMedia(mid)}
                        className="px-2.5 py-1 bg-slate-100 border border-slate-200 text-slate-800 rounded hover:bg-slate-200"
                      >
                        Customer Media {i + 1}
                      </button>
                    ))}
                    {selectedBooking.completionMediaIds.map((mid, i) => (
                      <button
                        key={mid}
                        type="button"
                        onClick={() => onPreviewMedia(mid)}
                        className="px-2.5 py-1 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded hover:bg-emerald-100"
                      >
                        Completion Proof {i + 1}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Assign / Transition Controls */}
              <div className="pt-3 border-t border-slate-200 space-y-2.5 text-xs">
                <div className="font-semibold text-slate-900">Dispatch & Lifecycle Control</div>
                <div className="flex gap-2">
                  <select
                    value={assignPartnerId}
                    onChange={(e) => setAssignPartnerId(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                  >
                    <option value="">Select eligible active partner...</option>
                    {partners.map((p) => (
                      <option key={p.partnerId} value={p.partnerId}>
                        {p.fullName} ({p.partnerId}) · {p.city} · {p.onlineStatus}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleAssign()}
                    className="px-3 py-1.5 bg-slate-900 text-white rounded font-medium hover:bg-slate-800 whitespace-nowrap"
                  >
                    Assign Partner
                  </button>
                </div>

                <input
                  type="text"
                  value={statusNote}
                  onChange={(e) => setStatusNote(e.target.value)}
                  placeholder="Lifecycle or cancellation note..."
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                />
                <div className="flex gap-2">
                  <select
                    value={nextStatus}
                    onChange={(e) => setNextStatus(e.target.value as BookingStatus)}
                    className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                  >
                    {BOOKING_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleStatusUpdate()}
                    className="px-3 py-1.5 bg-blue-700 text-white rounded font-medium hover:bg-blue-800 whitespace-nowrap"
                  >
                    Update Status
                  </button>
                </div>
              </div>

              {/* Chronological Timeline */}
              <div className="pt-3 border-t border-slate-200">
                <div className="text-xs font-semibold text-slate-900 mb-2">Chronological Booking Timeline</div>
                <div className="space-y-2 max-h-52 overflow-y-auto">
                  {selectedBooking.timeline.map((t, idx) => (
                    <div key={idx} className="p-2 bg-slate-50 border border-slate-200 rounded text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-900">{t.status}</span>
                        <span className="font-mono tabular-nums text-[11px] text-slate-500">
                          {formatDateTime(t.timestamp)}
                        </span>
                      </div>
                      {t.note && <div className="text-slate-600 mt-0.5">{t.note}</div>}
                      <div className="text-[11px] text-slate-400 font-mono">Actor: {t.actor}</div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
