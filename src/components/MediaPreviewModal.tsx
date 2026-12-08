import { useEffect, useState } from 'react';
import { Download, RotateCw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { apiRequest, formatBytes, formatDateTime } from '../lib/api';
import { MediaFile } from '../types';

interface MediaPreviewModalProps {
  fileId: string;
  onClose: () => void;
}

export function MediaPreviewModal({ fileId, onClose }: MediaPreviewModalProps) {
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [file, setFile] = useState<MediaFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  useEffect(() => {
    let active = true;
    setError(null);
    setSignedUrl(null);
    apiRequest<{ url: string; file: MediaFile }>(`/api/admin/media/${encodeURIComponent(fileId)}/signed-url`)
      .then((res) => {
        if (!active) return;
        setSignedUrl(res.url);
        setFile(res.file);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to fetch signed preview URL');
      });
    return () => {
      active = false;
    };
  }, [fileId]);

  const isImage = file?.mimeType.startsWith('image/');
  const isVideo = file?.mimeType.startsWith('video/');
  const isAudio = file?.mimeType.startsWith('audio/');

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900 truncate">
              {file ? file.fileName : `Secure Vault Preview (${fileId})`}
            </h3>
            {file && (
              <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                {file.fileId} · {file.sourceCategory} · {formatBytes(file.sizeBytes)} · {formatDateTime(file.uploadedAt)}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {isImage && (
              <>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
                  className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                  title="Zoom out"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="text-xs font-mono tabular-nums text-slate-600 w-12 text-center">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(3, z + 0.25))}
                  className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                  title="Zoom in"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                  className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                  title="Rotate 90 degrees"
                >
                  <RotateCw className="w-4 h-4" />
                </button>
              </>
            )}
            {signedUrl && (
              <a
                href={`${signedUrl}&download=1`}
                download={file?.fileName || fileId}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 bg-slate-100 overflow-auto flex items-center justify-center p-6 min-h-[380px]">
          {error && <div className="text-sm text-red-700 bg-red-50 border border-red-200 px-4 py-3 rounded-md">{error}</div>}
          {!error && !signedUrl && <div className="text-sm text-slate-500">Generating short-lived signed access URL...</div>}
          {signedUrl && isImage && (
            <img
              src={signedUrl}
              alt={file?.fileName || 'Secured document'}
              referrerPolicy="no-referrer"
              style={{ transform: `scale(${zoom}) rotate(${rotation}deg)` }}
              className="max-w-full max-h-[65vh] object-contain transition-transform duration-150 bg-white border border-slate-200"
            />
          )}
          {signedUrl && isVideo && (
            <video src={signedUrl} controls className="max-w-full max-h-[65vh] bg-black rounded-md" />
          )}
          {signedUrl && isAudio && (
            <div className="bg-white border border-slate-200 rounded-md p-6 w-full max-w-md">
              <p className="text-xs font-medium text-slate-700 mb-3">Authorized Customer Voice Recording</p>
              <audio src={signedUrl} controls className="w-full" />
            </div>
          )}
          {signedUrl && !isImage && !isVideo && !isAudio && (
            <iframe
              src={signedUrl}
              title={file?.fileName || 'Document preview'}
              className="w-full h-[65vh] bg-white border border-slate-200 rounded-md"
            />
          )}
        </div>
      </div>
    </div>
  );
}
