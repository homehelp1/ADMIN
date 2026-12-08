import React from 'react';

const STATUS_STYLE: Record<string, string> = {
  ACTIVE: 'text-emerald-800 bg-emerald-50 border-emerald-200',
  APPROVED: 'text-emerald-800 bg-emerald-50 border-emerald-200',
  VERIFIED: 'text-emerald-800 bg-emerald-50 border-emerald-200',
  COMPLETED: 'text-emerald-800 bg-emerald-50 border-emerald-200',
  CAPTURED: 'text-emerald-800 bg-emerald-50 border-emerald-200',
  RESOLVED: 'text-emerald-800 bg-emerald-50 border-emerald-200',
  ONLINE: 'text-emerald-800 bg-emerald-50 border-emerald-200',
  WORKING: 'text-blue-800 bg-blue-50 border-blue-200',
  IN_PROGRESS: 'text-blue-800 bg-blue-50 border-blue-200',
  ARRIVING: 'text-blue-800 bg-blue-50 border-blue-200',
  ACCEPTED: 'text-blue-800 bg-blue-50 border-blue-200',
  ASSIGNED: 'text-blue-800 bg-blue-50 border-blue-200',
  UNDER_REVIEW: 'text-amber-800 bg-amber-50 border-amber-200',
  PENDING: 'text-amber-800 bg-amber-50 border-amber-200',
  PENDING_APPROVAL: 'text-amber-800 bg-amber-50 border-amber-200',
  REQUESTED: 'text-amber-800 bg-amber-50 border-amber-200',
  RESUBMISSION_REQUIRED: 'text-amber-800 bg-amber-50 border-amber-200',
  INVESTIGATING: 'text-amber-800 bg-amber-50 border-amber-200',
  EVIDENCE_REQUESTED: 'text-amber-800 bg-amber-50 border-amber-200',
  PROCESSING: 'text-amber-800 bg-amber-50 border-amber-200',
  OPEN: 'text-amber-800 bg-amber-50 border-amber-200',
  REJECTED: 'text-red-800 bg-red-50 border-red-200',
  SUSPENDED: 'text-red-800 bg-red-50 border-red-200',
  FAILED: 'text-red-800 bg-red-50 border-red-200',
  CANCELLED: 'text-red-800 bg-red-50 border-red-200',
  DISPUTED: 'text-red-800 bg-red-50 border-red-200',
  ESCALATED: 'text-red-800 bg-red-50 border-red-200',
  FLAGGED: 'text-red-800 bg-red-50 border-red-200',
  REFUNDED: 'text-slate-800 bg-slate-100 border-slate-300',
  OFFLINE: 'text-slate-600 bg-slate-100 border-slate-200',
};

export function StatusLabel({ value }: { value: string }) {
  const cls = STATUS_STYLE[value] || 'text-slate-700 bg-slate-100 border-slate-200';
  return (
    <span className={`inline-block px-2 py-0.5 text-[11px] font-medium border rounded whitespace-nowrap ${cls}`}>
      {value.replace(/_/g, ' ')}
    </span>
  );
}
