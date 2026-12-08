import { useCallback, useEffect, useState } from 'react';
import { Eye } from 'lucide-react';
import { apiRequest, formatDateTime } from '../lib/api';
import { KycDocument, KycStatus } from '../types';
import { StatusLabel } from './StatusLabel';

interface KycCentreViewProps {
  onPreviewMedia: (fileId: string) => void;
  onOpenPartner360: (partnerId: string) => void;
  liveTick: number;
}

export function KycCentreView({ onPreviewMedia, onOpenPartner360, liveTick }: KycCentreViewProps) {
  const [docs, setDocs] = useState<KycDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [docTypeFilter, setDocTypeFilter] = useState('');

  const [selectedDoc, setSelectedDoc] = useState<KycDocument | null>(null);
  const [remarks, setRemarks] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    const params = new URLSearchParams();
    if (statusFilter) params.set('status', statusFilter);
    if (docTypeFilter) params.set('docType', docTypeFilter);
    try {
      const res = await apiRequest<{ documents: KycDocument[] }>(`/api/admin/kyc?${params.toString()}`);
      setDocs(res.documents);
      if (selectedDoc) {
        const refreshed = res.documents.find((d) => d.docId === selectedDoc.docId) || null;
        setSelectedDoc(refreshed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load KYC queue');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, docTypeFilter, selectedDoc]);

  useEffect(() => {
    void load();
  }, [load, liveTick]);

  const submitReview = async (status: KycStatus) => {
    if (!selectedDoc) return;
    setError(null);
    setSubmitting(true);
    try {
      await apiRequest(`/api/admin/kyc/${encodeURIComponent(selectedDoc.docId)}/review`, {
        method: 'POST',
        body: JSON.stringify({
          status,
          remarks: remarks.trim() || undefined,
          rejectionReason: rejectionReason.trim() || undefined,
        }),
      });
      setRemarks('');
      setRejectionReason('');
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Review action failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">KYC Verification Centre</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Inspect encrypted Aadhaar, PAN, live selfie, address, and banking documents via short-lived signed URLs
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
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
            value={docTypeFilter}
            onChange={(e) => setDocTypeFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
          >
            <option value="">All Document Types</option>
            <option value="AADHAAR">Aadhaar</option>
            <option value="PAN">PAN Card</option>
            <option value="PROFILE_PHOTO">Profile Photo</option>
            <option value="LIVE_SELFIE">Live Selfie</option>
            <option value="ADDRESS_PROOF">Address Proof</option>
            <option value="BANK_VERIFICATION">Bank Verification</option>
            <option value="SUPPORTING">Supporting Document</option>
          </select>
        </div>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-800 p-3 rounded-md text-xs">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-3.5 py-2.5">Partner</th>
                <th className="px-3.5 py-2.5">Document Type</th>
                <th className="px-3.5 py-2.5">Uploaded</th>
                <th className="px-3.5 py-2.5">Status</th>
                <th className="px-3.5 py-2.5">Reviewer</th>
                <th className="px-3.5 py-2.5 text-right">Preview</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    Loading KYC queue...
                  </td>
                </tr>
              ) : docs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    No KYC documents submitted yet.
                  </td>
                </tr>
              ) : (
                docs.map((d) => (
                  <tr
                    key={d.docId}
                    onClick={() => setSelectedDoc(d)}
                    className={`cursor-pointer transition-colors ${
                      selectedDoc?.docId === d.docId ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="px-3.5 py-2.5">
                      <div className="font-medium text-slate-900">{d.partner?.fullName || d.partnerId}</div>
                      <div className="text-[11px] text-slate-500 font-mono">{d.partnerId}</div>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <div className="font-medium">{d.docType}</div>
                      {d.maskedIdentifier && (
                        <div className="text-[11px] font-mono text-slate-500">{d.maskedIdentifier}</div>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono tabular-nums text-slate-500">
                      {formatDateTime(d.uploadedAt)}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <StatusLabel value={d.status} />
                    </td>
                    <td className="px-3.5 py-2.5">{d.reviewerName || 'Unassigned'}</td>
                    <td className="px-3.5 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          onPreviewMedia(d.mediaId);
                        }}
                        className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium"
                      >
                        <Eye className="w-3.5 h-3.5" /> Inspect
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Review Inspector Panel */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-4 space-y-4">
          {!selectedDoc ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Select a KYC document from the queue to inspect, verify, reject, or request resubmission.
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-200">
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    {selectedDoc.docType} · {selectedDoc.docId}
                  </div>
                  <div className="text-xs text-slate-500 font-mono mt-0.5">
                    Partner{' '}
                    <button
                      type="button"
                      onClick={() => onOpenPartner360(selectedDoc.partnerId)}
                      className="text-blue-700 hover:underline"
                    >
                      {selectedDoc.partnerId}
                    </button>{' '}
                    · Media {selectedDoc.mediaId}
                  </div>
                </div>
                <StatusLabel value={selectedDoc.status} />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onPreviewMedia(selectedDoc.mediaId)}
                  className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800"
                >
                  Open Secure Preview (Zoom / Rotate / Download)
                </button>
              </div>

              <div className="space-y-2.5 text-xs">
                <div>
                  <label className="block text-slate-700 font-medium mb-1">Reviewer Remarks (optional)</label>
                  <input
                    type="text"
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="Verification notes..."
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-medium mb-1">
                    Rejection / Resubmission Reason (required for Reject / Resubmit)
                  </label>
                  <input
                    type="text"
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    placeholder="e.g., Document glare obscures ID number"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void submitReview('UNDER_REVIEW')}
                    className="py-2 px-3 bg-slate-100 hover:bg-slate-200 text-slate-800 font-medium rounded"
                  >
                    Mark Under Review
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void submitReview('APPROVED')}
                    className="py-2 px-3 bg-emerald-700 hover:bg-emerald-800 text-white font-medium rounded"
                  >
                    Approve Document
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void submitReview('RESUBMISSION_REQUIRED')}
                    className="py-2 px-3 bg-amber-700 hover:bg-amber-800 text-white font-medium rounded"
                  >
                    Request Resubmission
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void submitReview('REJECTED')}
                    className="py-2 px-3 bg-red-700 hover:bg-red-800 text-white font-medium rounded"
                  >
                    Reject Document
                  </button>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200">
                <h4 className="text-xs font-semibold text-slate-900 mb-2">Previous Verification Attempts</h4>
                {selectedDoc.attempts.length === 0 ? (
                  <p className="text-xs text-slate-400">No prior review attempts recorded.</p>
                ) : (
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {selectedDoc.attempts.map((a) => (
                      <div key={a.attemptNumber} className="p-2.5 bg-slate-50 border border-slate-200 rounded text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-semibold">Attempt #{a.attemptNumber}</span>
                          <StatusLabel value={a.status} />
                        </div>
                        <div className="text-slate-600 mt-1">
                          {a.rejectionReason || a.remarks || 'No remarks'}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono mt-1">
                          {a.reviewerName} · {formatDateTime(a.reviewedAt)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
