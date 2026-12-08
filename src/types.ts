export type AdminRole =
  | 'SUPER_ADMIN'
  | 'OPERATIONS_ADMIN'
  | 'KYC_ADMIN'
  | 'FINANCE_ADMIN'
  | 'SUPPORT_ADMIN'
  | 'VIEWER';

export type KycStatus =
  | 'PENDING'
  | 'UNDER_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'RESUBMISSION_REQUIRED';

export type PartnerAccountStatus = 'PENDING_APPROVAL' | 'ACTIVE' | 'SUSPENDED' | 'REJECTED';
export type OnlineStatus = 'ONLINE' | 'OFFLINE' | 'WORKING';
export type BookingStatus =
  | 'REQUESTED'
  | 'ASSIGNED'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'ARRIVING'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'DISPUTED';

export interface AdminUser {
  adminId: string;
  name: string;
  email: string;
  role: AdminRole;
  active?: boolean;
  lastLoginAt?: string;
  createdAt?: string;
  permissions?: string[];
}

export interface PartnerLocationPoint {
  lat: number;
  lng: number;
  accuracyMeters?: number;
  addressLabel?: string;
  updatedAt: string;
}

export interface Partner {
  partnerId: string;
  fullName: string;
  profilePhotoMediaId?: string;
  mobile: string;
  email: string;
  dob?: string;
  address: string;
  city: string;
  serviceArea: string;
  categories: string[];
  skills: string[];
  experienceYears: number;
  registrationDate: string;
  kycStatus: KycStatus;
  accountStatus: PartnerAccountStatus;
  onlineStatus: OnlineStatus;
  locationSharingConsent: boolean;
  locationSharingConsentAt?: string;
  locationSharingActive: boolean;
  currentLocation?: PartnerLocationPoint;
  totalCompletedJobs: number;
  totalCancelledJobs: number;
  ratingAvg: number;
  ratingCount: number;
  totalEarnings: number;
  maskedAadhaar?: string;
  maskedPan?: string;
  maskedBankAccount?: string;
  ifscCode?: string;
  adminNotes: Array<{
    noteId: string;
    authorId: string;
    authorName: string;
    authorRole: AdminRole;
    content: string;
    createdAt: string;
  }>;
  activityLogs: Array<{
    activityId: string;
    type: string;
    description: string;
    timestamp: string;
    actor: string;
  }>;
}

export interface PartnerLocationLog {
  logId: string;
  partnerId: string;
  bookingId?: string;
  lat: number;
  lng: number;
  accuracyMeters?: number;
  purpose: 'ACTIVE_BOOKING' | 'AVAILABILITY_DISPATCH';
  recordedAt: string;
  expiresAt: string;
}

export interface KycDocument {
  docId: string;
  partnerId: string;
  docType: string;
  mediaId: string;
  uploadedAt: string;
  status: KycStatus;
  reviewerId?: string;
  reviewerName?: string;
  remarks?: string;
  rejectionReason?: string;
  maskedIdentifier?: string;
  attempts: Array<{
    attemptNumber: number;
    status: KycStatus;
    reviewerId?: string;
    reviewerName?: string;
    remarks?: string;
    rejectionReason?: string;
    reviewedAt: string;
  }>;
  partner?: Partner | null;
}

export interface MediaFile {
  fileId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sourceCategory: string;
  ownerType: 'PARTNER' | 'CUSTOMER';
  ownerId: string;
  bookingId?: string;
  complaintId?: string;
  uploadedAt: string;
  verificationStatus: 'PENDING' | 'VERIFIED' | 'FLAGGED' | 'REJECTED';
  sha256: string;
}

export interface Customer {
  customerId: string;
  name: string;
  mobile: string;
  email: string;
  registrationDate: string;
  savedAddresses: Array<{ label: string; address: string; city: string; lat?: number; lng?: number }>;
  accountStatus: 'ACTIVE' | 'RESTRICTED' | 'SUSPENDED';
  totalBookings: number;
  totalSpent: number;
}

export interface Booking {
  bookingId: string;
  customerId: string;
  partnerId?: string;
  serviceCategory: string;
  requirements: string;
  voiceMediaId?: string;
  mediaIds: string[];
  completionMediaIds: string[];
  bookingDate: string;
  acceptedAt?: string;
  startedAt?: string;
  completedAt?: string;
  cancelledAt?: string;
  cancellationReason?: string;
  pickupLocation?: { address: string; city: string; lat: number; lng: number };
  serviceLocation: { address: string; city: string; lat: number; lng: number };
  status: BookingStatus;
  timeline: Array<{ status: BookingStatus; timestamp: string; actor: string; note?: string }>;
  totalAmount: number;
  commissionRate: number;
  platformCommission: number;
  partnerEarnings: number;
  customerRating?: number;
  customerFeedback?: string;
  partner?: Partner | null;
  customer?: Customer | null;
}

export interface PaymentTransaction {
  transactionId: string;
  customerId: string;
  bookingId: string;
  method: string;
  gateway: string;
  gatewayReference: string;
  amount: number;
  status: 'INITIATED' | 'CAPTURED' | 'FAILED' | 'REFUNDED' | 'PARTIALLY_REFUNDED';
  refundStatus: 'NONE' | 'REQUESTED' | 'PROCESSED' | 'REJECTED';
  refundAmount: number;
  webhookVerified: boolean;
  timestamp: string;
  immutableHash: string;
}

export interface PartnerPayout {
  payoutId: string;
  partnerId: string;
  bookingId: string;
  serviceAmount: number;
  platformCommission: number;
  deductions: number;
  netEarnings: number;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'ON_HOLD';
  payoutTransactionId?: string;
  payoutDate?: string;
  createdAt: string;
  adjustedBy?: string;
  adjustmentReason?: string;
}

export interface Complaint {
  complaintId: string;
  customerId: string;
  partnerId?: string;
  bookingId: string;
  category: string;
  description: string;
  evidenceMediaIds: string[];
  createdAt: string;
  assignedAdminId?: string;
  assignedAdminName?: string;
  status: 'OPEN' | 'INVESTIGATING' | 'EVIDENCE_REQUESTED' | 'ESCALATED' | 'RESOLVED' | 'DISMISSED';
  refundStatus: 'NONE' | 'RECOMMENDED' | 'PROCESSED' | 'DENIED';
  resolutionRemarks?: string;
  internalNotes: Array<{
    noteId: string;
    authorId: string;
    authorName: string;
    note: string;
    createdAt: string;
  }>;
}

export interface AuditLog {
  auditId: string;
  timestamp: string;
  adminId: string;
  adminEmail: string;
  adminRole: AdminRole;
  action: string;
  resourceType: string;
  resourceId: string;
  summary: string;
  beforeState?: Record<string, unknown>;
  afterState?: Record<string, unknown>;
  ipAddress: string;
  prevHash: string;
  immutableHash: string;
}

export interface AdminNotification {
  notificationId: string;
  type: string;
  title: string;
  message: string;
  resourceType: string;
  resourceId: string;
  createdAt: string;
  readByAdminIds: string[];
}
