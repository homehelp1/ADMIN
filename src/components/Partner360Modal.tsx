import React, { useCallback, useEffect, useState } from 'react';
import { Eye, MapPin, Shield, Trash2, X } from 'lucide-react';
import { apiRequest, formatBytes, formatCurrency, formatDateTime } from '../lib/api';
import {
  Booking,
  Complaint,
  KycDocument,
  MediaFile,
  Partner,
  PartnerLocationLog,
  PartnerPayout,
  PaymentTransaction,
} from '../types';
import { StatusLabel } from './StatusLabel';

interface Partner360Data {
  partner: Partner;
  locationHistory: PartnerLocationLog[];
  kycDocuments: KycDocument[];
  mediaFiles: MediaFile[];
  bookings: Booking[];
  payments: PaymentTransaction[];
  payouts: PartnerPayout[];
  complaints: Complaint[];
  ratings: Array<{
    bookingId: string;
    customerId: string;
    serviceCategory: string;
    rating: number;
    feedback: string;
    date: string;
  }>;
}

const TABS = [
  'Overview',
  'Live Location',
  'Location History',
  'KYC Documents',
  'Uploaded Photos',
  'Bookings',
  'Work History',
  'Service History',
  'Payment History',
  'Ratings',
  'Complaints',
  'Activity Logs',
  'Admin Notes',
] as const;

type TabName = (typeof TABS)[number];

interface Partner360ModalProps {
  partnerId: string;
  onClose: () => void;
  onPreviewMedia: (fileId: string) => void;
  onMutated: () => void;
}

export function Partner360Modal({ partnerId, onClose, onPreviewMedia, onMutated }: Partner360ModalProps) {
  const [activeTab, setActiveTab] = useState<TabName>('Overview');
  const [data, setData] = useState<Partner360Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Edit form
  const [editing, setEditing] = useState(false);
  const [editCity, setEditCity] = useState('');
  const [editArea, setEditArea] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editExp, setEditExp] = useState(0);

  // Status reason / note
  const [statusReason, setStatusReason] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [revealedPii, setRevealedPii] = useState<{
    aadhaar: string;
    pan: string;
    bankAccount: string;
    ifscCode: string;
  } | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await apiRequest<Partner360Data>(`/api/admin/partners/${encodeURIComponent(partnerId)}`);
      setData(res);
      setEditCity(res.partner.city);
      setEditArea(res.partner.serviceArea);
      setEditAddress(res.partner.address);
      setEditExp(res.partner.experienceYears);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load partner profile');
    } finally {
      setLoading(false);
    }
  }, [partnerId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionMsg(null);
    setError(null);
    try {
      await apiRequest(`/api/admin/partners/${encodeURIComponent(partnerId)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          city: editCity,
          serviceArea: editArea,
          address: editAddress,
          experienceYears: Number(editExp),
        }),
      });
      setEditing(false);
      setActionMsg('Partner details updated.');
      onMutated();
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const handleStatusChange = async (accountStatus: 'ACTIVE' | 'REJECTED' | 'SUSPENDED') => {
    const reason = statusReason.trim() || `Administrative status set to ${accountStatus}`;
    setError(null);
    setActionMsg(null);
    try {
      await apiRequest(`/api/admin/partners/${encodeURIComponent(partnerId)}/status`, {
        method: 'POST',
        body: JSON.stringify({ accountStatus, reason }),
      });
      setStatusReason('');
      setActionMsg(`Partner status updated to ${accountStatus}.`);
      onMutated();
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action denied or failed');
    }
  };

  const handleRevealPii = async () => {
    setError(null);
    try {
      const res = await apiRequest<{ aadhaar: string; pan: string; bankAccount: string; ifscCode: string }>(
        `/api/admin/partners/${encodeURIComponent(partnerId)}/reveal-pii`,
        { method: 'POST' }
      );
      setRevealedPii(res);
      setActionMsg('Unmasked identity fields revealed and logged in Audit Logs.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Insufficient permissions to reveal sensitive PII');
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteInput.trim()) return;
    setError(null);
    try {
      await apiRequest(`/api/admin/partners/${encodeURIComponent(partnerId)}/notes`, {
        method: 'POST',
        body: JSON.stringify({ content: noteInput.trim() }),
      });
      setNoteInput('');
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add note');
    }
  };

  const handlePurgeLocation = async () => {
    setError(null);
    try {
      const res = await apiRequest<{ deletedCount: number }>(
        `/api/admin/partners/${encodeURIComponent(partnerId)}/location-history`,
        { method: 'DELETE' }
      );
      setActionMsg(`Purged ${res.deletedCount} location history records.`);
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retention purge failed');
    }
  };

  const p = data?.partner;

  return (
    <div className="fixed inset-0 z-40 bg-slate-950/60 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-6xl h-[90vh] flex flex-col overflow-hidden">
        {/* Top Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-base font-bold text-slate-900">
                {p ? p.fullName : `Partner ${partnerId}`}
              </h2>
              {p && <StatusLabel value={p.accountStatus} />}
              {p && <StatusLabel value={p.kycStatus} />}
              {p && <StatusLabel value={p.onlineStatus} />}
            </div>
            {p && (
              <p className="text-xs text-slate-500 font-mono tabular-nums mt-1">
                {p.partnerId} · {p.mobile} · {p.email} · {p.city} ({p.serviceArea})
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 13-Tab Bar */}
        <div className="border-b border-slate-200 bg-slate-50 px-4 flex items-center gap-1 overflow-x-auto shrink-0">
          {TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`px-3 py-2.5 text-xs font-medium whitespace-nowrap border-b-2 transition-colors ${
                activeTab === tab
                  ? 'border-blue-700 text-blue-700 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Feedback Banner */}
        {(error || actionMsg) && (
          <div className="px-6 pt-3 shrink-0">
            {error && <div className="p-2.5 text-xs bg-red-50 border border-red-200 text-red-800 rounded">{error}</div>}
            {actionMsg && (
              <div className="p-2.5 text-xs bg-emerald-50 border border-emerald-200 text-emerald-800 rounded">
                {actionMsg}
              </div>
            )}
          </div>
        )}

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {loading || !data || !p ? (
            <div className="text-sm text-slate-500">Loading Partner 360° profile...</div>
          ) : (
            <>
              {activeTab === 'Overview' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3.5 border border-slate-200 rounded-md">
                      <div className="text-[11px] text-slate-500">Completed Jobs</div>
                      <div className="text-lg font-bold font-mono tabular-nums mt-0.5">{p.totalCompletedJobs}</div>
                    </div>
                    <div className="p-3.5 border border-slate-200 rounded-md">
                      <div className="text-[11px] text-slate-500">Cancelled Jobs</div>
                      <div className="text-lg font-bold font-mono tabular-nums mt-0.5">{p.totalCancelledJobs}</div>
                    </div>
                    <div className="p-3.5 border border-slate-200 rounded-md">
                      <div className="text-[11px] text-slate-500">Customer Rating</div>
                      <div className="text-lg font-bold font-mono tabular-nums mt-0.5">
                        {p.ratingAvg ? `${p.ratingAvg} / 5 (${p.ratingCount})` : 'Unrated'}
                      </div>
                    </div>
                    <div className="p-3.5 border border-slate-200 rounded-md">
                      <div className="text-[11px] text-slate-500">Total Settled Earnings</div>
                      <div className="text-lg font-bold font-mono tabular-nums mt-0.5">
                        {formatCurrency(p.totalEarnings)}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="border border-slate-200 rounded-md p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-semibold text-slate-900">Personal & Service Profile</h3>
                        <button
                          type="button"
                          onClick={() => setEditing(!editing)}
                          className="text-xs text-blue-700 hover:underline font-medium"
                        >
                          {editing ? 'Cancel Edit' : 'Edit Permitted Fields'}
                        </button>
                      </div>
                      {editing ? (
                        <form onSubmit={handleSaveEdit} className="space-y-2.5 text-xs">
                          <div>
                            <label className="block text-slate-600 mb-1">City</label>
                            <input
                              value={editCity}
                              onChange={(e) => setEditCity(e.target.value)}
                              className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                            />
                          </div>
                          <div>
                            <label className="block text-slate-600 mb-1">Service Area</label>
                            <input
                              value={editArea}
                              onChange={(e) => setEditArea(e.target.value)}
                              className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                            />
                          </div>
                          <div>
                            <label className="block text-slate-600 mb-1">Address</label>
                            <input
                              value={editAddress}
                              onChange={(e) => setEditAddress(e.target.value)}
                              className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                            />
                          </div>
                          <div>
                            <label className="block text-slate-600 mb-1">Experience (Years)</label>
                            <input
                              type="number"
                              value={editExp}
                              onChange={(e) => setEditExp(Number(e.target.value))}
                              className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                            />
                          </div>
                          <button type="submit" className="px-3 py-1.5 bg-blue-700 text-white rounded font-medium">
                            Save Changes
                          </button>
                        </form>
                      ) : (
                        <dl className="grid grid-cols-2 gap-y-2 text-xs">
                          <dt className="text-slate-500">Registered</dt>
                          <dd className="font-mono tabular-nums">{formatDateTime(p.registrationDate)}</dd>
                          <dt className="text-slate-500">Date of Birth</dt>
                          <dd className="font-mono">{p.dob || '—'}</dd>
                          <dt className="text-slate-500">Address</dt>
                          <dd>{p.address}</dd>
                          <dt className="text-slate-500">City / Area</dt>
                          <dd>
                            {p.city} · {p.serviceArea}
                          </dd>
                          <dt className="text-slate-500">Categories</dt>
                          <dd>{p.categories.join(', ')}</dd>
                          <dt className="text-slate-500">Skills & Exp</dt>
                          <dd>
                            {p.skills.join(', ') || 'General'} · {p.experienceYears} yrs
                          </dd>
                        </dl>
                      )}
                    </div>

                    <div className="border border-slate-200 rounded-md p-4 space-y-4">
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <h3 className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5">
                            <Shield className="w-3.5 h-3.5 text-slate-500" /> Protected Identity & Banking
                          </h3>
                          <button
                            type="button"
                            onClick={() => void handleRevealPii()}
                            className="inline-flex items-center gap-1 text-xs text-blue-700 hover:underline font-medium"
                          >
                            <Eye className="w-3.5 h-3.5" /> Reveal (Audited)
                          </button>
                        </div>
                        <dl className="grid grid-cols-2 gap-y-1.5 text-xs font-mono">
                          <dt className="text-slate-500 font-sans">Aadhaar</dt>
                          <dd>{revealedPii ? revealedPii.aadhaar : p.maskedAadhaar || 'Not uploaded'}</dd>
                          <dt className="text-slate-500 font-sans">PAN</dt>
                          <dd>{revealedPii ? revealedPii.pan : p.maskedPan || 'Not uploaded'}</dd>
                          <dt className="text-slate-500 font-sans">Bank Account</dt>
                          <dd>{revealedPii ? revealedPii.bankAccount : p.maskedBankAccount || 'Not uploaded'}</dd>
                          <dt className="text-slate-500 font-sans">IFSC</dt>
                          <dd>{revealedPii ? revealedPii.ifscCode : p.ifscCode || '—'}</dd>
                        </dl>
                      </div>

                      <div className="pt-3 border-t border-slate-200 space-y-2">
                        <div className="text-xs font-semibold text-slate-900">Administrative Account Controls</div>
                        <input
                          type="text"
                          value={statusReason}
                          onChange={(e) => setStatusReason(e.target.value)}
                          placeholder="Reason for approval, rejection, or suspension..."
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void handleStatusChange('ACTIVE')}
                            className="px-3 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded hover:bg-emerald-800"
                          >
                            Approve / Activate
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleStatusChange('REJECTED')}
                            className="px-3 py-1.5 text-xs font-medium bg-red-700 text-white rounded hover:bg-red-800"
                          >
                            Reject Registration
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleStatusChange('SUSPENDED')}
                            className="px-3 py-1.5 text-xs font-medium bg-amber-700 text-white rounded hover:bg-amber-800"
                          >
                            Suspend Account
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'Live Location' && (
                <div className="border border-slate-200 rounded-md p-5 space-y-3 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <MapPin className="w-4 h-4 text-blue-700" />
                    <span>Authorized Live Location State</span>
                  </div>
                  <dl className="grid grid-cols-2 max-w-lg gap-y-2">
                    <dt className="text-slate-500">Online Status</dt>
                    <dd>
                      <StatusLabel value={p.onlineStatus} />
                    </dd>
                    <dt className="text-slate-500">Partner Consent Granted</dt>
                    <dd>{p.locationSharingConsent ? `Yes (${formatDateTime(p.locationSharingConsentAt)})` : 'No'}</dd>
                    <dt className="text-slate-500">Active Sharing</dt>
                    <dd>{p.locationSharingActive ? 'Active' : 'Inactive / Offline'}</dd>
                    <dt className="text-slate-500">Coordinates</dt>
                    <dd className="font-mono tabular-nums">
                      {p.onlineStatus !== 'OFFLINE' && p.currentLocation
                        ? `${p.currentLocation.lat}, ${p.currentLocation.lng}`
                        : 'Hidden (Partner offline or consent inactive)'}
                    </dd>
                    <dt className="text-slate-500">Last Location Timestamp</dt>
                    <dd className="font-mono tabular-nums">{formatDateTime(p.currentLocation?.updatedAt)}</dd>
                  </dl>
                </div>
              )}

              {activeTab === 'Location History' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-slate-500">
                      Operational investigation trail subject to 30-day retention & role authorization
                    </p>
                    <button
                      type="button"
                      onClick={() => void handlePurgeLocation()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-red-300 text-red-700 rounded hover:bg-red-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Purge History
                    </button>
                  </div>
                  <div className="border border-slate-200 rounded-md overflow-hidden">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="px-3 py-2">Timestamp</th>
                          <th className="px-3 py-2">Coordinates</th>
                          <th className="px-3 py-2">Accuracy</th>
                          <th className="px-3 py-2">Purpose</th>
                          <th className="px-3 py-2">Booking</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {data.locationHistory.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-3 py-6 text-center text-slate-400 font-sans">
                              No retained location logs available.
                            </td>
                          </tr>
                        ) : (
                          data.locationHistory.map((l) => (
                            <tr key={l.logId}>
                              <td className="px-3 py-2">{formatDateTime(l.recordedAt)}</td>
                              <td className="px-3 py-2">
                                {l.lat.toFixed(5)}, {l.lng.toFixed(5)}
                              </td>
                              <td className="px-3 py-2">{l.accuracyMeters ? `±${l.accuracyMeters}m` : '—'}</td>
                              <td className="px-3 py-2 font-sans">{l.purpose}</td>
                              <td className="px-3 py-2">{l.bookingId || '—'}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {activeTab === 'KYC Documents' && (
                <div className="border border-slate-200 rounded-md overflow-hidden">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="px-3 py-2">Doc Type</th>
                        <th className="px-3 py-2">Uploaded</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2">Reviewer</th>
                        <th className="px-3 py-2">Remarks</th>
                        <th className="px-3 py-2 text-right">Preview</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.kycDocuments.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-3 py-6 text-center text-slate-400">
                            No KYC documents uploaded yet.
                          </td>
                        </tr>
                      ) : (
                        data.kycDocuments.map((d) => (
                          <tr key={d.docId}>
                            <td className="px-3 py-2 font-medium">{d.docType}</td>
                            <td className="px-3 py-2 font-mono tabular-nums">{formatDateTime(d.uploadedAt)}</td>
                            <td className="px-3 py-2">
                              <StatusLabel value={d.status} />
                            </td>
                            <td className="px-3 py-2">{d.reviewerName || '—'}</td>
                            <td className="px-3 py-2 text-slate-600">{d.rejectionReason || d.remarks || '—'}</td>
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                onClick={() => onPreviewMedia(d.mediaId)}
                                className="text-blue-700 hover:underline font-medium"
                              >
                                Inspect
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {activeTab === 'Uploaded Photos' && (
                <div className="border border-slate-200 rounded-md overflow-hidden">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="px-3 py-2">File ID</th>
                        <th className="px-3 py-2">File Name</th>
                        <th className="px-3 py-2">Category</th>
                        <th className="px-3 py-2">Size</th>
                        <th className="px-3 py-2">Uploaded</th>
                        <th className="px-3 py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.mediaFiles.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-3 py-6 text-center text-slate-400">
                            No uploaded media files found.
                          </td>
                        </tr>
                      ) : (
                        data.mediaFiles.map((m) => (
                          <tr key={m.fileId}>
                            <td className="px-3 py-2 font-mono">{m.fileId}</td>
                            <td className="px-3 py-2">{m.fileName}</td>
                            <td className="px-3 py-2">{m.sourceCategory}</td>
                            <td className="px-3 py-2 font-mono tabular-nums">{formatBytes(m.sizeBytes)}</td>
                            <td className="px-3 py-2 font-mono tabular-nums">{formatDateTime(m.uploadedAt)}</td>
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                onClick={() => onPreviewMedia(m.fileId)}
                                className="text-blue-700 hover:underline font-medium"
                              >
                                View
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {(activeTab === 'Bookings' || activeTab === 'Work History') && (
                <div className="space-y-3">
                  {data.bookings.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400 border border-slate-200 rounded-md">
                      No bookings or work records for this partner yet.
                    </div>
                  ) : (
                    data.bookings.map((b) => (
                      <div key={b.bookingId} className="border border-slate-200 rounded-md p-4 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-semibold text-slate-900 font-mono">
                            {b.bookingId} · {b.serviceCategory} · Customer {b.customerId}
                          </div>
                          <StatusLabel value={b.status} />
                        </div>
                        <p className="text-slate-700">{b.requirements}</p>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums text-slate-600 pt-1">
                          <div>Booked: {formatDateTime(b.bookingDate)}</div>
                          <div>Accepted: {formatDateTime(b.acceptedAt)}</div>
                          <div>Started: {formatDateTime(b.startedAt)}</div>
                          <div>Completed: {formatDateTime(b.completedAt)}</div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                          <div className="font-mono tabular-nums">
                            Total {formatCurrency(b.totalAmount)} · Commission {formatCurrency(b.platformCommission)} ·
                            Partner Net <strong>{formatCurrency(b.partnerEarnings)}</strong>
                          </div>
                          <div className="flex items-center gap-2">
                            {b.voiceMediaId && (
                              <button
                                type="button"
                                onClick={() => onPreviewMedia(b.voiceMediaId!)}
                                className="text-blue-700 hover:underline"
                              >
                                Listen Voice
                              </button>
                            )}
                            {b.mediaIds.map((mid, idx) => (
                              <button
                                key={mid}
                                type="button"
                                onClick={() => onPreviewMedia(mid)}
                                className="text-blue-700 hover:underline"
                              >
                                Customer Media {idx + 1}
                              </button>
                            ))}
                            {b.completionMediaIds.map((mid, idx) => (
                              <button
                                key={mid}
                                type="button"
                                onClick={() => onPreviewMedia(mid)}
                                className="text-emerald-700 hover:underline"
                              >
                                Completion Proof {idx + 1}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === 'Service History' && (
                <div className="border border-slate-200 rounded-md p-4 text-xs space-y-3">
                  <div className="font-semibold text-slate-900">Service Categories & Outcomes</div>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                      <div className="text-slate-500">Total Assignments</div>
                      <div className="text-base font-bold font-mono tabular-nums mt-0.5">{data.bookings.length}</div>
                    </div>
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                      <div className="text-slate-500">Completed</div>
                      <div className="text-base font-bold font-mono tabular-nums mt-0.5">
                        {data.bookings.filter((b) => b.status === 'COMPLETED').length}
                      </div>
                    </div>
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded">
                      <div className="text-slate-500">Disputed / Cancelled</div>
                      <div className="text-base font-bold font-mono tabular-nums mt-0.5">
                        {data.bookings.filter((b) => b.status === 'DISPUTED' || b.status === 'CANCELLED').length}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'Payment History' && (
                <div className="border border-slate-200 rounded-md overflow-hidden">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="px-3 py-2">Payout ID</th>
                        <th className="px-3 py-2">Booking</th>
                        <th className="px-3 py-2 text-right">Service Amt</th>
                        <th className="px-3 py-2 text-right">Commission</th>
                        <th className="px-3 py-2 text-right">Deductions</th>
                        <th className="px-3 py-2 text-right">Net Earnings</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2">Payout Txn</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {data.payouts.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="px-3 py-6 text-center text-slate-400 font-sans">
                            No payout records generated yet.
                          </td>
                        </tr>
                      ) : (
                        data.payouts.map((po) => (
                          <tr key={po.payoutId}>
                            <td className="px-3 py-2">{po.payoutId}</td>
                            <td className="px-3 py-2">{po.bookingId}</td>
                            <td className="px-3 py-2 text-right">{formatCurrency(po.serviceAmount)}</td>
                            <td className="px-3 py-2 text-right">{formatCurrency(po.platformCommission)}</td>
                            <td className="px-3 py-2 text-right">{formatCurrency(po.deductions)}</td>
                            <td className="px-3 py-2 text-right font-semibold">{formatCurrency(po.netEarnings)}</td>
                            <td className="px-3 py-2 font-sans">
                              <StatusLabel value={po.status} />
                            </td>
                            <td className="px-3 py-2">{po.payoutTransactionId || 'Pending'}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {activeTab === 'Ratings' && (
                <div className="space-y-2.5">
                  {data.ratings.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400 border border-slate-200 rounded-md">
                      No customer ratings submitted yet.
                    </div>
                  ) : (
                    data.ratings.map((r) => (
                      <div key={r.bookingId} className="border border-slate-200 rounded-md p-3.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-semibold">
                            {r.bookingId} · {r.serviceCategory}
                          </span>
                          <span className="font-mono font-bold text-amber-700">{r.rating} / 5</span>
                        </div>
                        <p className="text-slate-700 mt-1">{r.feedback || 'No written feedback'}</p>
                        <div className="text-[11px] text-slate-400 font-mono mt-1">
                          Customer {r.customerId} · {formatDateTime(r.date)}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === 'Complaints' && (
                <div className="space-y-2.5">
                  {data.complaints.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400 border border-slate-200 rounded-md">
                      No complaints filed against this partner.
                    </div>
                  ) : (
                    data.complaints.map((c) => (
                      <div key={c.complaintId} className="border border-slate-200 rounded-md p-3.5 text-xs space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-semibold">
                            {c.complaintId} · {c.category}
                          </span>
                          <StatusLabel value={c.status} />
                        </div>
                        <p className="text-slate-700">{c.description}</p>
                        <div className="text-[11px] text-slate-500 font-mono">
                          Booking {c.bookingId} · {formatDateTime(c.createdAt)}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === 'Activity Logs' && (
                <div className="border border-slate-200 rounded-md divide-y divide-slate-100">
                  {p.activityLogs.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400">No activity recorded yet.</div>
                  ) : (
                    p.activityLogs.map((a) => (
                      <div key={a.activityId} className="px-4 py-2.5 text-xs flex items-center justify-between gap-4">
                        <div>
                          <span className="font-semibold text-slate-900">{a.type}</span>
                          <span className="text-slate-600 ml-2">{a.description}</span>
                        </div>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                          {formatDateTime(a.timestamp)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === 'Admin Notes' && (
                <div className="space-y-4">
                  <form onSubmit={handleAddNote} className="flex gap-2">
                    <input
                      type="text"
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      placeholder="Add internal administrative investigation note..."
                      className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-md"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
                    >
                      Add Note
                    </button>
                  </form>
                  <div className="space-y-2">
                    {p.adminNotes.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-400 border border-slate-200 rounded-md">
                        No administrative notes yet.
                      </div>
                    ) : (
                      p.adminNotes.map((n) => (
                        <div key={n.noteId} className="border border-slate-200 rounded-md p-3.5 text-xs">
                          <div className="flex items-center justify-between text-slate-500 mb-1">
                            <span>
                              <strong className="text-slate-900">{n.authorName}</strong> · {n.authorRole}
                            </span>
                            <span className="font-mono tabular-nums">{formatDateTime(n.createdAt)}</span>
                          </div>
                          <p className="text-slate-800">{n.content}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
