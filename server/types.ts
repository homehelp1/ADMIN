export enum AdminRole {
  SUPER_ADMIN = 'SUPER_ADMIN',
  OPERATIONS_ADMIN = 'OPERATIONS_ADMIN',
  KYC_ADMIN = 'KYC_ADMIN',
  FINANCE_ADMIN = 'FINANCE_ADMIN',
  SUPPORT_ADMIN = 'SUPPORT_ADMIN',
  VIEWER = 'VIEWER',
}

export enum KycStatus {
  PENDING = 'PENDING',
  UNDER_REVIEW = 'UNDER_REVIEW',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  RESUBMISSION_REQUIRED = 'RESUBMISSION_REQUIRED',
}

export enum PartnerAccountStatus {
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  ACTIVE = 'ACTIVE',
  SUSPENDED = 'SUSPENDED',
  REJECTED = 'REJECTED',
}

export enum OnlineStatus {
  ONLINE = 'ONLINE',
  OFFLINE = 'OFFLINE',
  WORKING = 'WORKING',
}

export enum DocumentType {
  AADHAAR = 'AADHAAR',
  PAN = 'PAN',
  PROFILE_PHOTO = 'PROFILE_PHOTO',
  LIVE_SELFIE = 'LIVE_SELFIE',
  ADDRESS_PROOF = 'ADDRESS_PROOF',
  BANK_VERIFICATION = 'BANK_VERIFICATION',
  SUPPORTING = 'SUPPORTING',
}

export enum MediaSourceCategory {
  PARTNER_REGISTRATION = 'PARTNER_REGISTRATION',
  PARTNER_KYC = 'PARTNER_KYC',
  PARTNER_PROFILE = 'PARTNER_PROFILE',
  BOOKING_REQUEST = 'BOOKING_REQUEST',
  CUSTOMER_VOICE = 'CUSTOMER_VOICE',
  CUSTOMER_PHOTO = 'CUSTOMER_PHOTO',
  CUSTOMER_VIDEO = 'CUSTOMER_VIDEO',
  COMPLETION_EVIDENCE = 'COMPLETION_EVIDENCE',
  COMPLAINT_EVIDENCE = 'COMPLAINT_EVIDENCE',
}

export enum MediaVerificationStatus {
  PENDING = 'PENDING',
  VERIFIED = 'VERIFIED',
  FLAGGED = 'FLAGGED',
  REJECTED = 'REJECTED',
}

export enum BookingStatus {
  REQUESTED = 'REQUESTED',
  ASSIGNED = 'ASSIGNED',
  ACCEPTED = 'ACCEPTED',
  REJECTED = 'REJECTED',
  ARRIVING = 'ARRIVING',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
  DISPUTED = 'DISPUTED',
}

export enum PaymentStatus {
  INITIATED = 'INITIATED',
  CAPTURED = 'CAPTURED',
  FAILED = 'FAILED',
  REFUNDED = 'REFUNDED',
  PARTIALLY_REFUNDED = 'PARTIALLY_REFUNDED',
}

export enum RefundStatus {
  NONE = 'NONE',
  REQUESTED = 'REQUESTED',
  PROCESSED = 'PROCESSED',
  REJECTED = 'REJECTED',
}

export enum PayoutStatus {
  PENDING = 'PENDING',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  ON_HOLD = 'ON_HOLD',
}

export enum ComplaintStatus {
  OPEN = 'OPEN',
  INVESTIGATING = 'INVESTIGATING',
  EVIDENCE_REQUESTED = 'EVIDENCE_REQUESTED',
  ESCALATED = 'ESCALATED',
  RESOLVED = 'RESOLVED',
  DISMISSED = 'DISMISSED',
}

export interface AdminUserRecord {
  adminId: string;
  name: string;
  email: string;
  passwordHash: string;
  role: AdminRole;
  active: boolean;
  lastLoginAt?: string;
  createdAt: string;
}

export interface PartnerLocationPoint {
  lat: number;
  lng: number;
  accuracyMeters?: number;
  addressLabel?: string;
  updatedAt: string;
}

export interface PartnerAdminNote {
  noteId: string;
  authorId: string;
  authorName: string;
  authorRole: AdminRole;
  content: string;
  createdAt: string;
}

export interface PartnerActivityEntry {
  activityId: string;
  type: 'LOGIN' | 'AVAILABILITY' | 'PROFILE_UPDATE' | 'KYC_SUBMISSION' | 'ADMIN_ACTION' | 'LOCATION_CONSENT';
  description: string;
  timestamp: string;
  actor: string;
}

export interface PartnerRecord {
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
  encryptedAadhaar?: string;
  maskedPan?: string;
  encryptedPan?: string;
  maskedBankAccount?: string;
  encryptedBankAccount?: string;
  ifscCode?: string;
  adminNotes: PartnerAdminNote[];
  activityLogs: PartnerActivityEntry[];
}

export interface PartnerLocationLogRecord {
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

export interface KycAttemptRecord {
  attemptNumber: number;
  status: KycStatus;
  reviewerId?: string;
  reviewerName?: string;
  remarks?: string;
  rejectionReason?: string;
  reviewedAt: string;
}

export interface KycDocumentRecord {
  docId: string;
  partnerId: string;
  docType: DocumentType;
  mediaId: string;
  uploadedAt: string;
  status: KycStatus;
  reviewerId?: string;
  reviewerName?: string;
  remarks?: string;
  rejectionReason?: string;
  maskedIdentifier?: string;
  attempts: KycAttemptRecord[];
}

export interface MediaFileRecord {
  fileId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sourceCategory: MediaSourceCategory;
  ownerType: 'PARTNER' | 'CUSTOMER';
  ownerId: string;
  bookingId?: string;
  complaintId?: string;
  uploadedAt: string;
  verificationStatus: MediaVerificationStatus;
  storageKey: string;
  gridFsId?: string;
  sha256: string;
}

export interface CustomerRecord {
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

export interface BookingTimelineItem {
  status: BookingStatus;
  timestamp: string;
  actor: string;
  note?: string;
}

export interface BookingRecord {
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
  timeline: BookingTimelineItem[];
  totalAmount: number;
  commissionRate: number;
  platformCommission: number;
  partnerEarnings: number;
  customerRating?: number;
  customerFeedback?: string;
}

export interface PaymentTransactionRecord {
  transactionId: string;
  customerId: string;
  bookingId: string;
  method: 'UPI' | 'CARD' | 'NETBANKING' | 'WALLET' | 'CASH';
  gateway: 'RAZORPAY' | 'STRIPE' | 'PAYTM' | 'DIRECT';
  gatewayReference: string;
  amount: number;
  status: PaymentStatus;
  refundStatus: RefundStatus;
  refundAmount: number;
  webhookVerified: boolean;
  timestamp: string;
  immutableHash: string;
}

export interface PartnerPayoutRecord {
  payoutId: string;
  partnerId: string;
  bookingId: string;
  serviceAmount: number;
  platformCommission: number;
  deductions: number;
  netEarnings: number;
  status: PayoutStatus;
  payoutTransactionId?: string;
  payoutDate?: string;
  createdAt: string;
  adjustedBy?: string;
  adjustmentReason?: string;
}

export interface ComplaintNoteRecord {
  noteId: string;
  authorId: string;
  authorName: string;
  note: string;
  createdAt: string;
}

export interface ComplaintRecord {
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
  status: ComplaintStatus;
  refundStatus: RefundStatus;
  resolutionRemarks?: string;
  internalNotes: ComplaintNoteRecord[];
}

export interface AuditLogRecord {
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

export interface NotificationRecord {
  notificationId: string;
  type: 'PARTNER_REGISTERED' | 'KYC_UPLOADED' | 'BOOKING_CREATED' | 'BOOKING_DISPUTED' | 'COMPLAINT_OPENED' | 'PAYMENT_FAILED' | 'LOCATION_STALE';
  title: string;
  message: string;
  resourceType: string;
  resourceId: string;
  createdAt: string;
  readByAdminIds: string[];
}
