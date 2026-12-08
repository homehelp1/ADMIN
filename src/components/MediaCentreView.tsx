import { useCallback, useEffect, useState } from 'react';
import { Eye, Search } from 'lucide-react';
import { apiRequest, formatBytes, formatDateTime } from '../lib/api';
import { MediaFile } from '../types';
import { StatusLabel } from './StatusLabel';

interface MediaCentreViewProps {
  onPreviewMedia: (fileId: string) => void;
  liveTick: number;
}

export function MediaCentreView({ onPreviewMedia, liveTick }: MediaCentreViewProps) {
  const [files, setFiles] = useState<MediaFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [sourceCategory, setSourceCategory] = useState('');
  const [verificationStatus, setVerificationStatus] = useState('');

  const load = useCallback(async () => {
    setError(null);
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (sourceCategory) params.set('sourceCategory', sourceCategory);
    if (verificationStatus) params.set('verificationStatus', verificationStatus);
    try {
      const res = await apiRequest<{ files: MediaFile[] }>(`/api/admin/media?${params.toString()}`);
      setFiles(res.files);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load media files');
    } finally {
      setLoading(false);
    }
  }, [q, sourceCategory, verificationStatus]);

  useEffect(() => {
    void load();
  }, [load, liveTick]);

  const setStatus = async (fileId: string, status: 'VERIFIED' | 'FLAGGED' | 'REJECTED') => {
    setError(null);
    try {
      await apiRequest(`/api/admin/media/${encodeURIComponent(fileId)}/verify`, {
        method: 'PATCH',
        body: JSON.stringify({ verificationStatus: status }),
      });
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update media verification status');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Media Management Centre</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Encrypted GridFS / Vault storage with short-lived signed previews for photos, videos, and customer voice requests
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-slate-600">{files.length} Files</span>
      </div>

      <div className="bg-white border border-slate-200 rounded-md p-3 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search File ID, filename, Partner/Customer ID, Booking ID..."
            className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md"
          />
        </div>
        <select
          value={sourceCategory}
          onChange={(e) => setSourceCategory(e.target.value)}
          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
        >
          <option value="">All Categories</option>
          <option value="PARTNER_REGISTRATION">Partner Registration</option>
          <option value="PARTNER_KYC">Partner KYC</option>
          <option value="PARTNER_PROFILE">Partner Profile</option>
          <option value="BOOKING_REQUEST">Booking Request</option>
          <option value="CUSTOMER_VOICE">Customer Voice</option>
          <option value="CUSTOMER_PHOTO">Customer Photo</option>
          <option value="CUSTOMER_VIDEO">Customer Video</option>
          <option value="COMPLETION_EVIDENCE">Completion Evidence</option>
          <option value="COMPLAINT_EVIDENCE">Complaint Evidence</option>
        </select>
        <select
          value={verificationStatus}
          onChange={(e) => setVerificationStatus(e.target.value)}
          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
        >
          <option value="">All Verification States</option>
          <option value="PENDING">Pending</option>
          <option value="VERIFIED">Verified</option>
          <option value="FLAGGED">Flagged</option>
          <option value="REJECTED">Rejected</option>
        </select>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-800 p-3 rounded-md text-xs">{error}</div>}

      <div className="bg-white border border-slate-200 rounded-md overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
            <tr>
              <th className="px-3.5 py-2.5">File ID</th>
              <th className="px-3.5 py-2.5">File Name & Type</th>
              <th className="px-3.5 py-2.5">Source Category</th>
              <th className="px-3.5 py-2.5">Owner ID</th>
              <th className="px-3.5 py-2.5">Booking ID</th>
              <th className="px-3.5 py-2.5 text-right">Size</th>
              <th className="px-3.5 py-2.5">Uploaded</th>
              <th className="px-3.5 py-2.5">Status</th>
              <th className="px-3.5 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                  Loading media vault...
                </td>
              </tr>
            ) : files.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                  No uploaded media records yet.
                </td>
              </tr>
            ) : (
              files.map((f) => (
                <tr key={f.fileId} className="hover:bg-slate-50">
                  <td className="px-3.5 py-2.5 font-mono">{f.fileId}</td>
                  <td className="px-3.5 py-2.5">
                    <div className="font-medium text-slate-900">{f.fileName}</div>
                    <div className="text-[11px] font-mono text-slate-500">{f.mimeType}</div>
                  </td>
                  <td className="px-3.5 py-2.5">{f.sourceCategory}</td>
                  <td className="px-3.5 py-2.5 font-mono">
                    {f.ownerType}: {f.ownerId}
                  </td>
                  <td className="px-3.5 py-2.5 font-mono">{f.bookingId || '—'}</td>
                  <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">{formatBytes(f.sizeBytes)}</td>
                  <td className="px-3.5 py-2.5 font-mono tabular-nums text-slate-500">{formatDateTime(f.uploadedAt)}</td>
                  <td className="px-3.5 py-2.5">
                    <StatusLabel value={f.verificationStatus} />
                  </td>
                  <td className="px-3.5 py-2.5 text-right whitespace-nowrap space-x-2">
                    <button
                      type="button"
                      onClick={() => onPreviewMedia(f.fileId)}
                      className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium"
                    >
                      <Eye className="w-3.5 h-3.5" /> Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => void setStatus(f.fileId, 'VERIFIED')}
                      className="text-emerald-700 hover:underline font-medium"
                    >
                      Verify
                    </button>
                    <button
                      type="button"
                      onClick={() => void setStatus(f.fileId, 'FLAGGED')}
                      className="text-amber-700 hover:underline font-medium"
                    >
                      Flag
                    </button>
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
