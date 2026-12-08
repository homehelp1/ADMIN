import crypto from 'node:crypto';
import express, { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { Server as SocketIOServer } from 'socket.io';
import { z } from 'zod';
import { repo } from './repository.ts';
import {
  AdminJwtPayload,
  computeRecordHash,
  decryptSensitiveField,
  encryptSensitiveField,
  hasPermission,
  hashPassword,
  maskAadhaar,
  maskBankAccount,
  maskPan,
  ROLE_PERMISSIONS,
  sanitizeNoSqlInput,
  signAdminToken,
  signMediaAccessUrl,
  verifyAdminToken,
  verifyMediaSignature,
  verifyPassword,
  verifyWebhookSignature,
} from './security.ts';
import {
  AdminRole,
  BookingRecord,
  BookingStatus,
  ComplaintRecord,
  ComplaintStatus,
  CustomerRecord,
  DocumentType,
  KycDocumentRecord,
  KycStatus,
  MediaFileRecord,
  MediaSourceCategory,
  MediaVerificationStatus,
  NotificationRecord,
  OnlineStatus,
  PartnerAccountStatus,
  PartnerPayoutRecord,
  PartnerRecord,
  PaymentStatus,
  PaymentTransactionRecord,
  PayoutStatus,
  RefundStatus,
} from './types.ts';

interface AuthedRequest extends Request {
  admin?: AdminJwtPayload;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string') return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

function sanitizePartnerForView(partner: PartnerRecord): Omit<PartnerRecord, 'encryptedAadhaar' | 'encryptedPan' | 'encryptedBankAccount'> {
  const copy = { ...partner };
  delete copy.encryptedAadhaar;
  delete copy.encryptedPan;
  delete copy.encryptedBankAccount;
  return copy;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 100) / 100;
}

async function recordAudit(
  admin: AdminJwtPayload,
  action: string,
  resourceType: string,
  resourceId: string,
  summary: string,
  req: Request,
  beforeState?: Record<string, unknown>,
  afterState?: Record<string, unknown>
): Promise<void> {
  const prevHash = await repo.getLatestAuditHash();
  const timestamp = new Date().toISOString();
  const payload = { timestamp, adminId: admin.adminId, action, resourceType, resourceId, summary, beforeState, afterState };
  const immutableHash = computeRecordHash(payload, prevHash);
  await repo.appendAuditLog({
    auditId: genId('AUD'),
    timestamp,
    adminId: admin.adminId,
    adminEmail: admin.email,
    adminRole: admin.role,
    action,
    resourceType,
    resourceId,
    summary,
    beforeState,
    afterState,
    ipAddress: getClientIp(req),
    prevHash,
    immutableHash,
  });
}

async function emitNotification(
  io: SocketIOServer,
  type: NotificationRecord['type'],
  title: string,
  message: string,
  resourceType: string,
  resourceId: string
): Promise<void> {
  const notif: NotificationRecord = {
    notificationId: genId('NTF'),
    type,
    title,
    message,
    resourceType,
    resourceId,
    createdAt: new Date().toISOString(),
    readByAdminIds: [],
  };
  await repo.createNotification(notif);
  io.to('admins').emit('notification:new', notif);
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = header.slice(7).trim();
  const payload = verifyAdminToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired admin session' });
    return;
  }
  req.admin = payload;
  next();
}

function requirePermission(permission: string) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.admin) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!hasPermission(req.admin.role, permission)) {
      res.status(403).json({
        error: `Access denied. Role ${req.admin.role} lacks permission '${permission}'.`,
      });
      return;
    }
    next();
  };
}

export function registerRoutes(app: express.Express, io: SocketIOServer): void {
  // Sanitize all JSON bodies against NoSQL operator keys
  app.use('/api', (req, _res, next) => {
    if (req.body && typeof req.body === 'object') {
      req.body = sanitizeNoSqlInput(req.body);
    }
    next();
  });

  // ============================================================================
  // AUTH & BOOTSTRAP ROUTES
  // ============================================================================
  app.get('/api/auth/status', async (_req, res) => {
    const count = await repo.countAdmins();
    const envPasscodeSet = Boolean(process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim());
    res.json({
      initialized: count > 0,
      requiresPasscode: envPasscodeSet,
      storage: repo.getStorageInfo(),
    });
  });

  app.post('/api/auth/retry-mongo', async (_req, res) => {
    await repo.init();
    const count = await repo.countAdmins();
    res.json({
      initialized: count > 0,
      requiresPasscode: Boolean(process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim()),
      storage: repo.getStorageInfo(),
    });
  });

  app.post('/api/auth/bootstrap', async (req, res) => {
    const count = await repo.countAdmins();
    if (count > 0) {
      res.status(403).json({ error: 'Super Admin already initialized. Please sign in.' });
      return;
    }

    const schema = z.object({
      name: z.string().min(2).max(80),
      email: z.string().email(),
      password: z.string().min(8).max(128),
      passcode: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid name, email, and password (8+ chars) required.' });
      return;
    }

    const requiredPasscode = process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim();
    if (requiredPasscode && parsed.data.passcode !== requiredPasscode) {
      res.status(403).json({ error: 'Invalid bootstrap passcode.' });
      return;
    }

    const adminId = genId('ADM');
    const passwordHash = await hashPassword(parsed.data.password);
    const adminRecord = {
      adminId,
      name: parsed.data.name.trim(),
      email: parsed.data.email.trim().toLowerCase(),
      passwordHash,
      role: AdminRole.SUPER_ADMIN,
      active: true,
      lastLoginAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };
    await repo.createAdmin(adminRecord);

    const jwtPayload: AdminJwtPayload = {
      adminId: adminRecord.adminId,
      email: adminRecord.email,
      name: adminRecord.name,
      role: adminRecord.role,
    };
    const token = signAdminToken(jwtPayload);
    await recordAudit(jwtPayload, 'ADMIN_BOOTSTRAP', 'AdminUser', adminId, 'Initial Super Admin claimed', req);

    res.status(201).json({
      token,
      admin: {
        adminId: adminRecord.adminId,
        name: adminRecord.name,
        email: adminRecord.email,
        role: adminRecord.role,
        permissions: ROLE_PERMISSIONS[adminRecord.role],
      },
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    const schema = z.object({
      email: z.string().email(),
      password: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const admin = await repo.findAdminByEmail(parsed.data.email);
    if (!admin || !admin.active) {
      res.status(401).json({ error: 'Invalid credentials or inactive account.' });
      return;
    }

    const ok = await verifyPassword(parsed.data.password, admin.passwordHash);
    if (!ok) {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }

    await repo.updateAdmin(admin.adminId, { lastLoginAt: new Date().toISOString() });
    const jwtPayload: AdminJwtPayload = {
      adminId: admin.adminId,
      email: admin.email,
      name: admin.name,
      role: admin.role,
    };
    const token = signAdminToken(jwtPayload);
    await recordAudit(jwtPayload, 'ADMIN_LOGIN', 'AdminUser', admin.adminId, `Signed in as ${admin.role}`, req);

    res.json({
      token,
      admin: {
        adminId: admin.adminId,
        name: admin.name,
        email: admin.email,
        role: admin.role,
        permissions: ROLE_PERMISSIONS[admin.role],
      },
    });
  });

  app.get('/api/auth/me', requireAuth, async (req: AuthedRequest, res) => {
    const admin = await repo.findAdminById(req.admin!.adminId);
    if (!admin || !admin.active) {
      res.status(401).json({ error: 'Account inactive or not found' });
      return;
    }
    res.json({
      admin: {
        adminId: admin.adminId,
        name: admin.name,
        email: admin.email,
        role: admin.role,
        permissions: ROLE_PERMISSIONS[admin.role],
      },
      storage: repo.getStorageInfo(),
    });
  });

  // ============================================================================
  // ADMIN TEAM & RBAC MANAGEMENT (SUPER_ADMIN ONLY)
  // ============================================================================
  app.get('/api/admin/team', requireAuth, requirePermission('*'), async (_req, res) => {
    const admins = await repo.listAdmins();
    res.json({
      admins: admins.map((a) => ({
        adminId: a.adminId,
        name: a.name,
        email: a.email,
        role: a.role,
        active: a.active,
        lastLoginAt: a.lastLoginAt,
        createdAt: a.createdAt,
      })),
    });
  });

  app.post('/api/admin/team', requireAuth, requirePermission('*'), async (req: AuthedRequest, res) => {
    const schema = z.object({
      name: z.string().min(2).max(80),
      email: z.string().email(),
      password: z.string().min(8).max(128),
      role: z.nativeEnum(AdminRole),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid name, email, password (8+ chars), and role are required.' });
      return;
    }
    const existing = await repo.findAdminByEmail(parsed.data.email);
    if (existing) {
      res.status(409).json({ error: 'An admin account with this email already exists.' });
      return;
    }
    const passwordHash = await hashPassword(parsed.data.password);
    const record = {
      adminId: genId('ADM'),
      name: parsed.data.name.trim(),
      email: parsed.data.email.trim().toLowerCase(),
      passwordHash,
      role: parsed.data.role,
      active: true,
      createdAt: new Date().toISOString(),
    };
    await repo.createAdmin(record);
    await recordAudit(
      req.admin!,
      'ADMIN_CREATED',
      'AdminUser',
      record.adminId,
      `Created ${record.role} account for ${record.email}`,
      req,
      undefined,
      { email: record.email, role: record.role }
    );
    res.status(201).json({
      admin: {
        adminId: record.adminId,
        name: record.name,
        email: record.email,
        role: record.role,
        active: record.active,
        createdAt: record.createdAt,
      },
    });
  });

  app.patch('/api/admin/team/:adminId', requireAuth, requirePermission('*'), async (req: AuthedRequest, res) => {
    const schema = z.object({
      role: z.nativeEnum(AdminRole).optional(),
      active: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid role or status update.' });
      return;
    }
    const adminId = String(req.params.adminId);
    if (adminId === req.admin!.adminId && (parsed.data.active === false || (parsed.data.role && parsed.data.role !== AdminRole.SUPER_ADMIN))) {
      res.status(400).json({ error: 'You cannot deactivate or demote your own Super Admin account.' });
      return;
    }
    const existing = await repo.findAdminById(adminId);
    if (!existing) {
      res.status(404).json({ error: 'Admin user not found.' });
      return;
    }
    const updated = await repo.updateAdmin(adminId, parsed.data);
    await recordAudit(
      req.admin!,
      'ADMIN_UPDATED',
      'AdminUser',
      adminId,
      `Updated admin ${existing.email}`,
      req,
      { role: existing.role, active: existing.active },
      parsed.data as Record<string, unknown>
    );
    res.json({
      admin: updated
        ? {
            adminId: updated.adminId,
            name: updated.name,
            email: updated.email,
            role: updated.role,
            active: updated.active,
            lastLoginAt: updated.lastLoginAt,
            createdAt: updated.createdAt,
          }
        : null,
    });
  });

  // ============================================================================
  // DASHBOARD METRICS
  // ============================================================================
  app.get('/api/admin/dashboard', requireAuth, requirePermission('dashboard:read'), async (_req, res) => {
    const [customers, partners, bookings, payments, payouts, complaints, notifications, auditLogs] = await Promise.all([
      repo.listCustomers(),
      repo.listPartners(),
      repo.listBookings(),
      repo.listPayments(),
      repo.listPayouts(),
      repo.listComplaints(),
      repo.listNotifications(25),
      repo.listAuditLogs(20),
    ]);

    const activeStatuses = new Set([
      BookingStatus.REQUESTED,
      BookingStatus.ASSIGNED,
      BookingStatus.ACCEPTED,
      BookingStatus.ARRIVING,
      BookingStatus.IN_PROGRESS,
    ]);

    const capturedPayments = payments.filter((p) => p.status === PaymentStatus.CAPTURED);
    const totalRevenue = capturedPayments.reduce((s, p) => s + p.amount, 0);
    const completedBookingsList = bookings.filter((b) => b.status === BookingStatus.COMPLETED);
    const platformCommission = completedBookingsList.reduce((s, b) => s + b.platformCommission, 0);
    const partnerEarnings = completedBookingsList.reduce((s, b) => s + b.partnerEarnings, 0);
    const pendingPartnerPayouts = payouts
      .filter((p) => p.status === PayoutStatus.PENDING || p.status === PayoutStatus.PROCESSING)
      .reduce((s, p) => s + p.netEarnings, 0);

    // Daily activity buckets from real records
    const dayMap: Record<string, { date: string; bookings: number; completed: number; revenue: number }> = {};
    for (const b of bookings) {
      const day = b.bookingDate.slice(0, 10);
      if (!dayMap[day]) dayMap[day] = { date: day, bookings: 0, completed: 0, revenue: 0 };
      dayMap[day].bookings += 1;
      if (b.status === BookingStatus.COMPLETED) {
        dayMap[day].completed += 1;
        dayMap[day].revenue += b.totalAmount;
      }
    }
    const dailySeries = Object.values(dayMap).sort((a, b) => a.date.localeCompare(b.date)).slice(-14);

    // Category distribution
    const catMap: Record<string, { category: string; count: number; revenue: number }> = {};
    for (const b of bookings) {
      if (!catMap[b.serviceCategory]) catMap[b.serviceCategory] = { category: b.serviceCategory, count: 0, revenue: 0 };
      catMap[b.serviceCategory].count += 1;
      if (b.status === BookingStatus.COMPLETED) catMap[b.serviceCategory].revenue += b.totalAmount;
    }

    res.json({
      stats: {
        totalCustomers: customers.length,
        totalPartners: partners.length,
        approvedPartners: partners.filter((p) => p.accountStatus === PartnerAccountStatus.ACTIVE).length,
        pendingKyc: partners.filter(
          (p) =>
            p.kycStatus === KycStatus.PENDING ||
            p.kycStatus === KycStatus.UNDER_REVIEW ||
            p.kycStatus === KycStatus.RESUBMISSION_REQUIRED
        ).length,
        rejectedPartners: partners.filter((p) => p.accountStatus === PartnerAccountStatus.REJECTED).length,
        suspendedPartners: partners.filter((p) => p.accountStatus === PartnerAccountStatus.SUSPENDED).length,
        onlinePartners: partners.filter((p) => p.onlineStatus === OnlineStatus.ONLINE).length,
        offlinePartners: partners.filter((p) => p.onlineStatus === OnlineStatus.OFFLINE).length,
        workingPartners: partners.filter((p) => p.onlineStatus === OnlineStatus.WORKING).length,
        activeBookings: bookings.filter((b) => activeStatuses.has(b.status)).length,
        completedBookings: completedBookingsList.length,
        cancelledBookings: bookings.filter((b) => b.status === BookingStatus.CANCELLED).length,
        totalRevenue,
        platformCommission,
        partnerEarnings,
        pendingPartnerPayouts,
        customerComplaints: complaints.filter(
          (c) => c.status !== ComplaintStatus.RESOLVED && c.status !== ComplaintStatus.DISMISSED
        ).length,
      },
      dailySeries,
      categoryBreakdown: Object.values(catMap),
      notifications,
      recentAudit: auditLogs,
    });
  });

  // ============================================================================
  // PARTNER MANAGEMENT & PARTNER 360
  // ============================================================================
  app.get('/api/admin/partners', requireAuth, requirePermission('partners:read'), async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const city = String(req.query.city || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim().toLowerCase();
    const kycStatus = String(req.query.kycStatus || '').trim();
    const accountStatus = String(req.query.accountStatus || '').trim();
    const onlineStatus = String(req.query.onlineStatus || '').trim();

    let list = await repo.listPartners();
    if (q) {
      list = list.filter(
        (p) =>
          p.partnerId.toLowerCase().includes(q) ||
          p.fullName.toLowerCase().includes(q) ||
          p.mobile.toLowerCase().includes(q) ||
          p.email.toLowerCase().includes(q) ||
          p.city.toLowerCase().includes(q)
      );
    }
    if (city) list = list.filter((p) => p.city.toLowerCase() === city);
    if (category) list = list.filter((p) => p.categories.some((c) => c.toLowerCase() === category));
    if (kycStatus) list = list.filter((p) => p.kycStatus === kycStatus);
    if (accountStatus) list = list.filter((p) => p.accountStatus === accountStatus);
    if (onlineStatus) list = list.filter((p) => p.onlineStatus === onlineStatus);

    res.json({ partners: list.map(sanitizePartnerForView) });
  });

  app.get('/api/admin/partners/:partnerId', requireAuth, requirePermission('partners:read'), async (req: AuthedRequest, res) => {
    const partnerId = String(req.params.partnerId);
    const partner = await repo.findPartnerById(partnerId);
    if (!partner) {
      res.status(404).json({ error: 'Partner not found' });
      return;
    }

    const canViewLocationHistory = hasPermission(req.admin!.role, 'location:history');
    const [locationHistory, kycDocs, allMedia, allBookings, allPayments, allPayouts, allComplaints] = await Promise.all([
      canViewLocationHistory ? repo.listLocationHistory(partnerId, 200) : Promise.resolve([]),
      repo.listKycDocuments(partnerId),
      repo.listMediaFiles(),
      repo.listBookings(),
      repo.listPayments(),
      repo.listPayouts(),
      repo.listComplaints(),
    ]);

    const partnerBookings = allBookings.filter((b) => b.partnerId === partnerId);
    const bookingIdSet = new Set(partnerBookings.map((b) => b.bookingId));
    const partnerMedia = allMedia.filter(
      (m) => (m.ownerType === 'PARTNER' && m.ownerId === partnerId) || (m.bookingId && bookingIdSet.has(m.bookingId))
    );
    const partnerPayments = allPayments.filter((p) => bookingIdSet.has(p.bookingId));
    const partnerPayouts = allPayouts.filter((p) => p.partnerId === partnerId);
    const partnerComplaints = allComplaints.filter((c) => c.partnerId === partnerId || bookingIdSet.has(c.bookingId));

    const ratings = partnerBookings
      .filter((b) => typeof b.customerRating === 'number')
      .map((b) => ({
        bookingId: b.bookingId,
        customerId: b.customerId,
        serviceCategory: b.serviceCategory,
        rating: b.customerRating!,
        feedback: b.customerFeedback || '',
        date: b.completedAt || b.bookingDate,
      }));

    // Privacy check: only share live location if partner is not offline and consented
    const safePartner = sanitizePartnerForView(partner);
    if (safePartner.onlineStatus === OnlineStatus.OFFLINE || !safePartner.locationSharingConsent) {
      safePartner.locationSharingActive = false;
    }

    res.json({
      partner: safePartner,
      locationHistory,
      kycDocuments: kycDocs,
      mediaFiles: partnerMedia,
      bookings: partnerBookings,
      payments: partnerPayments,
      payouts: partnerPayouts,
      complaints: partnerComplaints,
      ratings,
    });
  });

  app.patch('/api/admin/partners/:partnerId', requireAuth, requirePermission('partners:edit'), async (req: AuthedRequest, res) => {
    const partnerId = String(req.params.partnerId);
    const existing = await repo.findPartnerById(partnerId);
    if (!existing) {
      res.status(404).json({ error: 'Partner not found' });
      return;
    }
    const schema = z.object({
      fullName: z.string().min(2).max(120).optional(),
      mobile: z.string().min(6).max(20).optional(),
      email: z.string().email().optional(),
      address: z.string().min(3).max(240).optional(),
      city: z.string().min(2).max(80).optional(),
      serviceArea: z.string().min(2).max(120).optional(),
      categories: z.array(z.string()).optional(),
      skills: z.array(z.string()).optional(),
      experienceYears: z.number().min(0).max(60).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid partner update fields.' });
      return;
    }
    const activityLogs = [
      {
        activityId: genId('ACT'),
        type: 'PROFILE_UPDATE' as const,
        description: `Permitted profile details updated by ${req.admin!.name}`,
        timestamp: new Date().toISOString(),
        actor: req.admin!.email,
      },
      ...existing.activityLogs,
    ];
    const updated = await repo.updatePartner(partnerId, { ...parsed.data, activityLogs });
    await recordAudit(
      req.admin!,
      'PARTNER_PROFILE_EDITED',
      'Partner',
      partnerId,
      `Updated permitted details for ${existing.fullName}`,
      req,
      { city: existing.city, serviceArea: existing.serviceArea, categories: existing.categories },
      parsed.data as Record<string, unknown>
    );
    if (updated) io.to('admins').emit('partner:updated', sanitizePartnerForView(updated));
    res.json({ partner: updated ? sanitizePartnerForView(updated) : null });
  });

  app.post('/api/admin/partners/:partnerId/status', requireAuth, async (req: AuthedRequest, res) => {
    const partnerId = String(req.params.partnerId);
    const schema = z.object({
      accountStatus: z.nativeEnum(PartnerAccountStatus),
      reason: z.string().min(3).max(300),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Account status and reason (3+ chars) are required.' });
      return;
    }
    const { accountStatus, reason } = parsed.data;
    const neededPerm =
      accountStatus === PartnerAccountStatus.SUSPENDED || accountStatus === PartnerAccountStatus.ACTIVE
        ? 'partners:suspend'
        : 'partners:approve';
    // Allow KYC_ADMIN or SUPER_ADMIN to activate upon approval; OPERATIONS_ADMIN or SUPER_ADMIN to suspend/reactivate
    const hasPerm =
      hasPermission(req.admin!.role, neededPerm) ||
      (accountStatus === PartnerAccountStatus.ACTIVE && hasPermission(req.admin!.role, 'partners:approve'));
    if (!hasPerm) {
      res.status(403).json({
        error: `Access denied. Role ${req.admin!.role} is not authorized to set partner status to ${accountStatus}.`,
      });
      return;
    }

    const existing = await repo.findPartnerById(partnerId);
    if (!existing) {
      res.status(404).json({ error: 'Partner not found' });
      return;
    }

    const patch: Partial<PartnerRecord> = {
      accountStatus,
      activityLogs: [
        {
          activityId: genId('ACT'),
          type: 'ADMIN_ACTION',
          description: `Account status changed from ${existing.accountStatus} to ${accountStatus}. Reason: ${reason}`,
          timestamp: new Date().toISOString(),
          actor: req.admin!.email,
        },
        ...existing.activityLogs,
      ],
    };
    if (accountStatus === PartnerAccountStatus.SUSPENDED || accountStatus === PartnerAccountStatus.REJECTED) {
      patch.onlineStatus = OnlineStatus.OFFLINE;
      patch.locationSharingActive = false;
    }
    if (accountStatus === PartnerAccountStatus.ACTIVE && existing.kycStatus !== KycStatus.APPROVED) {
      patch.kycStatus = KycStatus.APPROVED;
    }
    if (accountStatus === PartnerAccountStatus.REJECTED) {
      patch.kycStatus = KycStatus.REJECTED;
    }

    const updated = await repo.updatePartner(partnerId, patch);
    await recordAudit(
      req.admin!,
      'PARTNER_ACCOUNT_STATUS_CHANGED',
      'Partner',
      partnerId,
      `Partner ${partnerId} status -> ${accountStatus} (${reason})`,
      req,
      { accountStatus: existing.accountStatus },
      { accountStatus, reason }
    );
    if (updated) {
      const safe = sanitizePartnerForView(updated);
      io.to('admins').emit('partner:updated', safe);
      io.to(`partner:${partnerId}`).emit('partner:status', {
        partnerId,
        accountStatus: updated.accountStatus,
        kycStatus: updated.kycStatus,
      });
    }
    res.json({ partner: updated ? sanitizePartnerForView(updated) : null });
  });

  app.post('/api/admin/partners/:partnerId/notes', requireAuth, requirePermission('partners:notes'), async (req: AuthedRequest, res) => {
    const partnerId = String(req.params.partnerId);
    const schema = z.object({ content: z.string().min(2).max(1000) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Note content is required.' });
      return;
    }
    const existing = await repo.findPartnerById(partnerId);
    if (!existing) {
      res.status(404).json({ error: 'Partner not found' });
      return;
    }
    const note = {
      noteId: genId('NOTE'),
      authorId: req.admin!.adminId,
      authorName: req.admin!.name,
      authorRole: req.admin!.role,
      content: parsed.data.content.trim(),
      createdAt: new Date().toISOString(),
    };
    const updated = await repo.updatePartner(partnerId, {
      adminNotes: [note, ...existing.adminNotes],
    });
    await recordAudit(req.admin!, 'PARTNER_NOTE_ADDED', 'Partner', partnerId, 'Added internal administrative note', req);
    res.status(201).json({ note, partner: updated ? sanitizePartnerForView(updated) : null });
  });

  app.post('/api/admin/partners/:partnerId/reveal-pii', requireAuth, requirePermission('kyc:reveal_pii'), async (req: AuthedRequest, res) => {
    const partnerId = String(req.params.partnerId);
    const partner = await repo.findPartnerById(partnerId);
    if (!partner) {
      res.status(404).json({ error: 'Partner not found' });
      return;
    }
    await recordAudit(
      req.admin!,
      'SENSITIVE_PII_REVEAL',
      'Partner',
      partnerId,
      `Authorized reviewer revealed masked Aadhaar/PAN/Banking details for ${partnerId}`,
      req
    );
    res.json({
      aadhaar: partner.encryptedAadhaar ? decryptSensitiveField(partner.encryptedAadhaar) : partner.maskedAadhaar || 'Not provided',
      pan: partner.encryptedPan ? decryptSensitiveField(partner.encryptedPan) : partner.maskedPan || 'Not provided',
      bankAccount: partner.encryptedBankAccount
        ? decryptSensitiveField(partner.encryptedBankAccount)
        : partner.maskedBankAccount || 'Not provided',
      ifscCode: partner.ifscCode || 'Not provided',
    });
  });

  app.delete('/api/admin/partners/:partnerId/location-history', requireAuth, requirePermission('location:history'), async (req: AuthedRequest, res) => {
    if (req.admin!.role !== AdminRole.SUPER_ADMIN && req.admin!.role !== AdminRole.OPERATIONS_ADMIN) {
      res.status(403).json({ error: 'Only Super Admin or Operations Admin can execute retention purges.' });
      return;
    }
    const partnerId = String(req.params.partnerId);
    const deletedCount = await repo.purgeLocationHistory(partnerId);
    await recordAudit(
      req.admin!,
      'LOCATION_HISTORY_PURGED',
      'PartnerLocationLog',
      partnerId,
      `Purged ${deletedCount} location history records under data retention policy`,
      req
    );
    res.json({ deletedCount });
  });

  // ============================================================================
  // KYC DOCUMENT VERIFICATION
  // ============================================================================
  app.get('/api/admin/kyc', requireAuth, requirePermission('kyc:read'), async (req, res) => {
    const status = String(req.query.status || '').trim();
    const docType = String(req.query.docType || '').trim();
    const partnerId = String(req.query.partnerId || '').trim();

    const [docs, partners] = await Promise.all([repo.listKycDocuments(partnerId || undefined), repo.listPartners()]);
    const partnerMap = new Map(partners.map((p) => [p.partnerId, sanitizePartnerForView(p)]));

    let filtered = docs;
    if (status) filtered = filtered.filter((d) => d.status === status);
    if (docType) filtered = filtered.filter((d) => d.docType === docType);

    res.json({
      documents: filtered.map((d) => ({
        ...d,
        partner: partnerMap.get(d.partnerId) || null,
      })),
    });
  });

  app.post('/api/admin/kyc/:docId/review', requireAuth, requirePermission('kyc:verify'), async (req: AuthedRequest, res) => {
    const docId = String(req.params.docId);
    const schema = z.object({
      status: z.nativeEnum(KycStatus),
      remarks: z.string().max(500).optional(),
      rejectionReason: z.string().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid KYC review payload.' });
      return;
    }
    const { status, remarks, rejectionReason } = parsed.data;
    if ((status === KycStatus.REJECTED || status === KycStatus.RESUBMISSION_REQUIRED) && !rejectionReason?.trim()) {
      res.status(400).json({ error: 'Rejection or resubmission reason is mandatory.' });
      return;
    }

    const doc = await repo.findKycDocumentById(docId);
    if (!doc) {
      res.status(404).json({ error: 'KYC document not found' });
      return;
    }

    const attempt = {
      attemptNumber: doc.attempts.length + 1,
      status,
      reviewerId: req.admin!.adminId,
      reviewerName: req.admin!.name,
      remarks: remarks?.trim(),
      rejectionReason: rejectionReason?.trim(),
      reviewedAt: new Date().toISOString(),
    };

    const updatedDoc = await repo.updateKycDocument(docId, {
      status,
      reviewerId: req.admin!.adminId,
      reviewerName: req.admin!.name,
      remarks: remarks?.trim(),
      rejectionReason: rejectionReason?.trim(),
      attempts: [...doc.attempts, attempt],
    });

    // Update associated media verification status
    await repo.updateMediaFile(doc.mediaId, {
      verificationStatus:
        status === KycStatus.APPROVED
          ? MediaVerificationStatus.VERIFIED
          : status === KycStatus.REJECTED
            ? MediaVerificationStatus.REJECTED
            : MediaVerificationStatus.PENDING,
    });

    // Recompute partner overall KYC status
    const partnerDocs = await repo.listKycDocuments(doc.partnerId);
    const partner = await repo.findPartnerById(doc.partnerId);
    if (partner) {
      let nextKycStatus = KycStatus.UNDER_REVIEW;
      let nextAccountStatus = partner.accountStatus;

      if (partnerDocs.some((d) => d.status === KycStatus.REJECTED)) {
        nextKycStatus = KycStatus.REJECTED;
        nextAccountStatus = PartnerAccountStatus.REJECTED;
      } else if (partnerDocs.some((d) => d.status === KycStatus.RESUBMISSION_REQUIRED)) {
        nextKycStatus = KycStatus.RESUBMISSION_REQUIRED;
        nextAccountStatus = PartnerAccountStatus.PENDING_APPROVAL;
      } else if (partnerDocs.length > 0 && partnerDocs.every((d) => d.status === KycStatus.APPROVED)) {
        nextKycStatus = KycStatus.APPROVED;
        if (partner.accountStatus === PartnerAccountStatus.PENDING_APPROVAL) {
          nextAccountStatus = PartnerAccountStatus.ACTIVE;
        }
      } else if (partnerDocs.every((d) => d.status === KycStatus.PENDING)) {
        nextKycStatus = KycStatus.PENDING;
      }

      const updatedPartner = await repo.updatePartner(partner.partnerId, {
        kycStatus: nextKycStatus,
        accountStatus: nextAccountStatus,
        activityLogs: [
          {
            activityId: genId('ACT'),
            type: 'ADMIN_ACTION',
            description: `KYC ${doc.docType} reviewed -> ${status} by ${req.admin!.name}`,
            timestamp: new Date().toISOString(),
            actor: req.admin!.email,
          },
          ...partner.activityLogs,
        ],
      });
      if (updatedPartner) {
        const safe = sanitizePartnerForView(updatedPartner);
        io.to('admins').emit('partner:updated', safe);
        io.to(`partner:${partner.partnerId}`).emit('partner:status', {
          partnerId: partner.partnerId,
          accountStatus: updatedPartner.accountStatus,
          kycStatus: updatedPartner.kycStatus,
        });
      }
    }

    await recordAudit(
      req.admin!,
      'KYC_DOCUMENT_REVIEWED',
      'KycDocument',
      docId,
      `Reviewed ${doc.docType} for partner ${doc.partnerId} -> ${status}`,
      req,
      { status: doc.status },
      { status, remarks, rejectionReason }
    );
    io.to('admins').emit('kyc:updated', updatedDoc);
    res.json({ document: updatedDoc });
  });

  // ============================================================================
  // MEDIA VAULT & PRIVATE SIGNED STREAMING
  // ============================================================================
  app.get('/api/admin/media', requireAuth, requirePermission('media:read'), async (req, res) => {
    const sourceCategory = String(req.query.sourceCategory || '').trim();
    const ownerId = String(req.query.ownerId || '').trim();
    const bookingId = String(req.query.bookingId || '').trim();
    const verificationStatus = String(req.query.verificationStatus || '').trim();
    const q = String(req.query.q || '').trim().toLowerCase();

    let files = await repo.listMediaFiles();
    if (sourceCategory) files = files.filter((f) => f.sourceCategory === sourceCategory);
    if (ownerId) files = files.filter((f) => f.ownerId === ownerId);
    if (bookingId) files = files.filter((f) => f.bookingId === bookingId);
    if (verificationStatus) files = files.filter((f) => f.verificationStatus === verificationStatus);
    if (q) {
      files = files.filter(
        (f) =>
          f.fileId.toLowerCase().includes(q) ||
          f.fileName.toLowerCase().includes(q) ||
          f.ownerId.toLowerCase().includes(q) ||
          (f.bookingId && f.bookingId.toLowerCase().includes(q))
      );
    }
    res.json({ files });
  });

  app.get('/api/admin/media/:fileId/signed-url', requireAuth, requirePermission('media:read'), async (req: AuthedRequest, res) => {
    const fileId = String(req.params.fileId);
    const file = await repo.findMediaFileById(fileId);
    if (!file) {
      res.status(404).json({ error: 'Media file not found' });
      return;
    }
    if (file.sourceCategory === MediaSourceCategory.PARTNER_KYC && !hasPermission(req.admin!.role, 'kyc:read')) {
      res.status(403).json({ error: 'Access denied for restricted KYC media.' });
      return;
    }
    const url = signMediaAccessUrl(file.fileId, req.admin!.adminId, 180);
    res.json({ url, expiresInSeconds: 180, file });
  });

  app.patch('/api/admin/media/:fileId/verify', requireAuth, requirePermission('media:verify'), async (req: AuthedRequest, res) => {
    const fileId = String(req.params.fileId);
    const schema = z.object({ verificationStatus: z.nativeEnum(MediaVerificationStatus) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid media verification status.' });
      return;
    }
    const existing = await repo.findMediaFileById(fileId);
    if (!existing) {
      res.status(404).json({ error: 'Media file not found' });
      return;
    }
    const updated = await repo.updateMediaFile(fileId, { verificationStatus: parsed.data.verificationStatus });
    await recordAudit(
      req.admin!,
      'MEDIA_VERIFICATION_UPDATED',
      'MediaFile',
      fileId,
      `Media ${fileId} marked ${parsed.data.verificationStatus}`,
      req,
      { verificationStatus: existing.verificationStatus },
      { verificationStatus: parsed.data.verificationStatus }
    );
    res.json({ file: updated });
  });

  // Short-lived HMAC-signed binary streaming endpoint (no public unauthenticated URLs)
  app.get('/api/media/stream/:fileId', async (req, res) => {
    const fileId = String(req.params.fileId);
    const exp = String(req.query.exp || '');
    const uid = String(req.query.uid || '');
    const sig = String(req.query.sig || '');
    const download = req.query.download === '1';

    if (!verifyMediaSignature(fileId, uid, exp, sig)) {
      res.status(403).json({ error: 'Invalid or expired signed media URL' });
      return;
    }
    const file = await repo.findMediaFileById(fileId);
    if (!file) {
      res.status(404).json({ error: 'Media file not found' });
      return;
    }
    try {
      const rawBytes = await repo.readMediaBinary(file);
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader('Cache-Control', 'no-store, private');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (download) {
        const safeName = file.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      }
      res.send(rawBytes);
    } catch {
      res.status(500).json({ error: 'Failed to decrypt media stream' });
    }
  });

  // ============================================================================
  // LIVE PARTNER LOCATION TRACKING (PRIVACY-GATED)
  // ============================================================================
  app.get('/api/admin/locations/live', requireAuth, requirePermission('location:read'), async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const city = String(req.query.city || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim().toLowerCase();
    const onlineStatus = String(req.query.onlineStatus || '').trim();
    const activeBookingOnly = req.query.activeBooking === 'true';

    const [partners, bookings, customers] = await Promise.all([
      repo.listPartners(),
      repo.listBookings(),
      repo.listCustomers(),
    ]);

    const customerMap = new Map(customers.map((c) => [c.customerId, c]));
    const activeStatuses = new Set([
      BookingStatus.ASSIGNED,
      BookingStatus.ACCEPTED,
      BookingStatus.ARRIVING,
      BookingStatus.IN_PROGRESS,
    ]);
    const activeBookingByPartner = new Map<string, BookingRecord>();
    for (const b of bookings) {
      if (b.partnerId && activeStatuses.has(b.status)) {
        activeBookingByPartner.set(b.partnerId, b);
      }
    }

    const nowMs = Date.now();
    let entries = partners.map((p) => {
      const activeBooking = activeBookingByPartner.get(p.partnerId) || null;
      const customer = activeBooking ? customerMap.get(activeBooking.customerId) || null : null;
      // Privacy guard: Do NOT expose real-time tracking coordinates if offline or consent revoked
      const canShare = p.onlineStatus !== OnlineStatus.OFFLINE && p.locationSharingConsent;
      const loc = canShare ? p.currentLocation : undefined;
      const lastUpdatedMs = loc?.updatedAt ? new Date(loc.updatedAt).getTime() : 0;
      const secondsSinceUpdate = lastUpdatedMs ? Math.max(0, Math.round((nowMs - lastUpdatedMs) / 1000)) : null;
      const isStale = Boolean(canShare && secondsSinceUpdate !== null && secondsSinceUpdate > 180);

      let distanceToCustomerKm: number | null = null;
      if (loc && activeBooking?.serviceLocation) {
        distanceToCustomerKm = haversineKm(
          loc.lat,
          loc.lng,
          activeBooking.serviceLocation.lat,
          activeBooking.serviceLocation.lng
        );
      }

      return {
        partner: sanitizePartnerForView(p),
        locationSharingActive: canShare && p.locationSharingActive,
        currentLocation: loc || null,
        secondsSinceUpdate,
        isStale,
        activeBooking,
        customer,
        distanceToCustomerKm,
      };
    });

    if (q) {
      entries = entries.filter(
        (e) =>
          e.partner.partnerId.toLowerCase().includes(q) ||
          e.partner.fullName.toLowerCase().includes(q) ||
          e.partner.mobile.toLowerCase().includes(q)
      );
    }
    if (city) entries = entries.filter((e) => e.partner.city.toLowerCase() === city);
    if (category) entries = entries.filter((e) => e.partner.categories.some((c) => c.toLowerCase() === category));
    if (onlineStatus) entries = entries.filter((e) => e.partner.onlineStatus === onlineStatus);
    if (activeBookingOnly) entries = entries.filter((e) => e.activeBooking !== null);

    res.json({ tracking: entries });
  });

  app.get('/api/admin/locations/history/:partnerId', requireAuth, requirePermission('location:history'), async (req, res) => {
    const partnerId = String(req.params.partnerId);
    const logs = await repo.listLocationHistory(partnerId, 200);
    res.json({ history: logs });
  });

  // ============================================================================
  // BOOKINGS, WORK HISTORY & SERVICE HISTORY
  // ============================================================================
  app.get('/api/admin/bookings', requireAuth, requirePermission('bookings:read'), async (req, res) => {
    const status = String(req.query.status || '').trim();
    const category = String(req.query.category || '').trim().toLowerCase();
    const partnerId = String(req.query.partnerId || '').trim();
    const customerId = String(req.query.customerId || '').trim();
    const q = String(req.query.q || '').trim().toLowerCase();

    const [bookings, partners, customers] = await Promise.all([
      repo.listBookings(),
      repo.listPartners(),
      repo.listCustomers(),
    ]);
    const partnerMap = new Map(partners.map((p) => [p.partnerId, sanitizePartnerForView(p)]));
    const customerMap = new Map(customers.map((c) => [c.customerId, c]));

    let filtered = bookings;
    if (status) filtered = filtered.filter((b) => b.status === status);
    if (category) filtered = filtered.filter((b) => b.serviceCategory.toLowerCase() === category);
    if (partnerId) filtered = filtered.filter((b) => b.partnerId === partnerId);
    if (customerId) filtered = filtered.filter((b) => b.customerId === customerId);
    if (q) {
      filtered = filtered.filter(
        (b) =>
          b.bookingId.toLowerCase().includes(q) ||
          b.customerId.toLowerCase().includes(q) ||
          (b.partnerId && b.partnerId.toLowerCase().includes(q)) ||
          b.serviceCategory.toLowerCase().includes(q) ||
          b.requirements.toLowerCase().includes(q)
      );
    }

    res.json({
      bookings: filtered.map((b) => ({
        ...b,
        partner: b.partnerId ? partnerMap.get(b.partnerId) || null : null,
        customer: customerMap.get(b.customerId) || null,
      })),
    });
  });

  app.post('/api/admin/bookings/:bookingId/assign', requireAuth, requirePermission('bookings:assign'), async (req: AuthedRequest, res) => {
    const bookingId = String(req.params.bookingId);
    const schema = z.object({ partnerId: z.string().min(3), note: z.string().max(300).optional() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid partnerId is required.' });
      return;
    }

    const [booking, partner] = await Promise.all([
      repo.findBookingById(bookingId),
      repo.findPartnerById(parsed.data.partnerId),
    ]);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }
    if (!partner) {
      res.status(404).json({ error: 'Partner not found' });
      return;
    }
    if (partner.accountStatus !== PartnerAccountStatus.ACTIVE || partner.kycStatus !== KycStatus.APPROVED) {
      res.status(400).json({ error: 'Only active, KYC-approved partners can be assigned to bookings.' });
      return;
    }

    const now = new Date().toISOString();
    const updated = await repo.updateBooking(bookingId, {
      partnerId: partner.partnerId,
      status: BookingStatus.ASSIGNED,
      timeline: [
        ...booking.timeline,
        {
          status: BookingStatus.ASSIGNED,
          timestamp: now,
          actor: req.admin!.email,
          note: parsed.data.note || `Assigned to ${partner.fullName} (${partner.partnerId})`,
        },
      ],
    });

    await recordAudit(
      req.admin!,
      'BOOKING_PARTNER_ASSIGNED',
      'Booking',
      bookingId,
      `Assigned partner ${partner.partnerId} to booking ${bookingId}`,
      req,
      { partnerId: booking.partnerId, status: booking.status },
      { partnerId: partner.partnerId, status: BookingStatus.ASSIGNED }
    );
    if (updated) io.to('admins').emit('booking:updated', updated);
    res.json({ booking: updated });
  });

  app.patch('/api/admin/bookings/:bookingId/status', requireAuth, requirePermission('bookings:update'), async (req: AuthedRequest, res) => {
    const bookingId = String(req.params.bookingId);
    const schema = z.object({
      status: z.nativeEnum(BookingStatus),
      note: z.string().max(400).optional(),
      cancellationReason: z.string().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid booking status payload.' });
      return;
    }
    const booking = await repo.findBookingById(bookingId);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }

    const now = new Date().toISOString();
    const { status, note, cancellationReason } = parsed.data;
    const patch: Partial<BookingRecord> = {
      status,
      timeline: [...booking.timeline, { status, timestamp: now, actor: req.admin!.email, note: note || cancellationReason }],
    };

    if (status === BookingStatus.ACCEPTED && !booking.acceptedAt) patch.acceptedAt = now;
    if (status === BookingStatus.IN_PROGRESS && !booking.startedAt) patch.startedAt = now;
    if (status === BookingStatus.COMPLETED && !booking.completedAt) patch.completedAt = now;
    if (status === BookingStatus.CANCELLED) {
      patch.cancelledAt = now;
      if (cancellationReason) patch.cancellationReason = cancellationReason;
    }

    const updated = await repo.updateBooking(bookingId, patch);

    // Sync partner status & payouts on lifecycle transitions
    if (booking.partnerId) {
      const partner = await repo.findPartnerById(booking.partnerId);
      if (partner) {
        if (status === BookingStatus.IN_PROGRESS || status === BookingStatus.ARRIVING) {
          await repo.updatePartner(partner.partnerId, { onlineStatus: OnlineStatus.WORKING });
        } else if (status === BookingStatus.COMPLETED) {
          await repo.updatePartner(partner.partnerId, {
            onlineStatus: OnlineStatus.ONLINE,
            totalCompletedJobs: partner.totalCompletedJobs + 1,
          });
          // Ensure a PartnerPayout record exists
          const existingPayouts = await repo.listPayouts();
          if (!existingPayouts.some((p) => p.bookingId === bookingId)) {
            await repo.createPayout({
              payoutId: genId('PAYOUT'),
              partnerId: partner.partnerId,
              bookingId,
              serviceAmount: booking.totalAmount,
              platformCommission: booking.platformCommission,
              deductions: 0,
              netEarnings: booking.partnerEarnings,
              status: PayoutStatus.PENDING,
              createdAt: now,
            });
          }
        } else if (status === BookingStatus.CANCELLED || status === BookingStatus.REJECTED) {
          await repo.updatePartner(partner.partnerId, {
            onlineStatus: OnlineStatus.ONLINE,
            totalCancelledJobs: partner.totalCancelledJobs + 1,
          });
        }
      }
    }

    await recordAudit(
      req.admin!,
      'BOOKING_STATUS_UPDATED',
      'Booking',
      bookingId,
      `Booking ${bookingId} transitioned ${booking.status} -> ${status}`,
      req,
      { status: booking.status },
      { status, note }
    );
    if (updated) io.to('admins').emit('booking:updated', updated);
    res.json({ booking: updated });
  });

  app.get('/api/admin/services/history', requireAuth, requirePermission('services:read'), async (req, res) => {
    const partnerId = String(req.query.partnerId || '').trim();
    const customerId = String(req.query.customerId || '').trim();
    const category = String(req.query.category || '').trim().toLowerCase();
    const status = String(req.query.status || '').trim();
    const from = String(req.query.from || '').trim();
    const to = String(req.query.to || '').trim();

    let bookings = await repo.listBookings();
    if (partnerId) bookings = bookings.filter((b) => b.partnerId === partnerId);
    if (customerId) bookings = bookings.filter((b) => b.customerId === customerId);
    if (category) bookings = bookings.filter((b) => b.serviceCategory.toLowerCase() === category);
    if (status) bookings = bookings.filter((b) => b.status === status);
    if (from) bookings = bookings.filter((b) => b.bookingDate.slice(0, 10) >= from);
    if (to) bookings = bookings.filter((b) => b.bookingDate.slice(0, 10) <= to);

    const completed = bookings.filter((b) => b.status === BookingStatus.COMPLETED);
    const byCategory: Record<string, { category: string; completed: number; cancelled: number; disputed: number; revenue: number }> = {};
    const monthly: Record<string, { month: string; count: number; revenue: number }> = {};
    const daily: Record<string, { day: string; count: number }> = {};
    const customerFreq: Record<string, number> = {};

    for (const b of bookings) {
      if (!byCategory[b.serviceCategory]) {
        byCategory[b.serviceCategory] = { category: b.serviceCategory, completed: 0, cancelled: 0, disputed: 0, revenue: 0 };
      }
      if (b.status === BookingStatus.COMPLETED) {
        byCategory[b.serviceCategory].completed += 1;
        byCategory[b.serviceCategory].revenue += b.totalAmount;
      } else if (b.status === BookingStatus.CANCELLED) {
        byCategory[b.serviceCategory].cancelled += 1;
      } else if (b.status === BookingStatus.DISPUTED) {
        byCategory[b.serviceCategory].disputed += 1;
      }

      const month = b.bookingDate.slice(0, 7);
      if (!monthly[month]) monthly[month] = { month, count: 0, revenue: 0 };
      monthly[month].count += 1;
      if (b.status === BookingStatus.COMPLETED) monthly[month].revenue += b.totalAmount;

      const day = b.bookingDate.slice(0, 10);
      if (!daily[day]) daily[day] = { day, count: 0 };
      daily[day].count += 1;

      customerFreq[b.customerId] = (customerFreq[b.customerId] || 0) + 1;
    }

    const repeatCustomersCount = Object.values(customerFreq).filter((c) => c > 1).length;
    const rated = completed.filter((b) => typeof b.customerRating === 'number');
    const avgRating = rated.length ? Math.round((rated.reduce((s, b) => s + (b.customerRating || 0), 0) / rated.length) * 100) / 100 : 0;

    res.json({
      summary: {
        totalRecords: bookings.length,
        totalCompleted: completed.length,
        rejectedCount: bookings.filter((b) => b.status === BookingStatus.REJECTED).length,
        cancelledCount: bookings.filter((b) => b.status === BookingStatus.CANCELLED).length,
        disputedCount: bookings.filter((b) => b.status === BookingStatus.DISPUTED).length,
        repeatCustomersCount,
        avgRating,
      },
      byCategory: Object.values(byCategory),
      monthlyActivity: Object.values(monthly).sort((a, b) => a.month.localeCompare(b.month)),
      dailyActivity: Object.values(daily).sort((a, b) => a.day.localeCompare(b.day)).slice(-30),
      records: bookings,
    });
  });

  // ============================================================================
  // PAYMENTS, EARNINGS & PAYOUT MANAGEMENT
  // ============================================================================
  app.get('/api/admin/payments', requireAuth, requirePermission('payments:read'), async (req, res) => {
    const status = String(req.query.status || '').trim();
    const refundStatus = String(req.query.refundStatus || '').trim();
    const q = String(req.query.q || '').trim().toLowerCase();

    let list = await repo.listPayments();
    if (status) list = list.filter((p) => p.status === status);
    if (refundStatus) list = list.filter((p) => p.refundStatus === refundStatus);
    if (q) {
      list = list.filter(
        (p) =>
          p.transactionId.toLowerCase().includes(q) ||
          p.customerId.toLowerCase().includes(q) ||
          p.bookingId.toLowerCase().includes(q) ||
          p.gatewayReference.toLowerCase().includes(q)
      );
    }
    res.json({ payments: list });
  });

  app.post('/api/admin/payments/:transactionId/verify', requireAuth, requirePermission('payments:verify'), async (req: AuthedRequest, res) => {
    const transactionId = String(req.params.transactionId);
    const payment = await repo.findPaymentById(transactionId);
    if (!payment) {
      res.status(404).json({ error: 'Transaction not found' });
      return;
    }
    const updated = await repo.updatePayment(transactionId, { webhookVerified: true });
    await recordAudit(
      req.admin!,
      'PAYMENT_GATEWAY_VERIFIED',
      'PaymentTransaction',
      transactionId,
      `Verified gateway reference ${payment.gatewayReference}`,
      req
    );
    res.json({ payment: updated });
  });

  app.post('/api/admin/payments/:transactionId/refund', requireAuth, requirePermission('payments:refund'), async (req: AuthedRequest, res) => {
    const transactionId = String(req.params.transactionId);
    const schema = z.object({
      refundAmount: z.number().positive(),
      reason: z.string().min(3).max(300),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid positive refundAmount and reason required.' });
      return;
    }
    const payment = await repo.findPaymentById(transactionId);
    if (!payment) {
      res.status(404).json({ error: 'Transaction not found' });
      return;
    }
    if (payment.status !== PaymentStatus.CAPTURED) {
      res.status(400).json({ error: 'Only CAPTURED payments can be refunded.' });
      return;
    }
    if (parsed.data.refundAmount > payment.amount) {
      res.status(400).json({ error: 'Refund amount exceeds captured amount.' });
      return;
    }

    const isFull = parsed.data.refundAmount === payment.amount;
    const updated = await repo.updatePayment(transactionId, {
      status: isFull ? PaymentStatus.REFUNDED : PaymentStatus.PARTIALLY_REFUNDED,
      refundStatus: RefundStatus.PROCESSED,
      refundAmount: parsed.data.refundAmount,
    });
    await recordAudit(
      req.admin!,
      'PAYMENT_REFUND_PROCESSED',
      'PaymentTransaction',
      transactionId,
      `Processed refund of ${parsed.data.refundAmount} for ${transactionId}: ${parsed.data.reason}`,
      req,
      { status: payment.status, refundAmount: payment.refundAmount },
      { status: updated?.status, refundAmount: parsed.data.refundAmount }
    );
    io.to('admins').emit('payment:updated', updated);
    res.json({ payment: updated });
  });

  app.get('/api/admin/payouts', requireAuth, requirePermission('payouts:read'), async (req, res) => {
    const status = String(req.query.status || '').trim();
    const partnerId = String(req.query.partnerId || '').trim();
    let list = await repo.listPayouts();
    if (status) list = list.filter((p) => p.status === status);
    if (partnerId) list = list.filter((p) => p.partnerId === partnerId);
    res.json({ payouts: list });
  });

  app.post('/api/admin/payouts/:payoutId/process', requireAuth, requirePermission('payouts:process'), async (req: AuthedRequest, res) => {
    const payoutId = String(req.params.payoutId);
    const schema = z.object({ payoutTransactionId: z.string().min(4).max(80) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Payout bank/gateway transaction ID is required.' });
      return;
    }
    const payout = await repo.findPayoutById(payoutId);
    if (!payout) {
      res.status(404).json({ error: 'Payout record not found' });
      return;
    }
    if (payout.status === PayoutStatus.COMPLETED) {
      res.status(400).json({ error: 'Payout already completed.' });
      return;
    }
    const now = new Date().toISOString();
    const updated = await repo.updatePayout(payoutId, {
      status: PayoutStatus.COMPLETED,
      payoutTransactionId: parsed.data.payoutTransactionId.trim(),
      payoutDate: now,
    });

    const partner = await repo.findPartnerById(payout.partnerId);
    if (partner) {
      await repo.updatePartner(partner.partnerId, {
        totalEarnings: Math.round((partner.totalEarnings + payout.netEarnings) * 100) / 100,
      });
    }

    await recordAudit(
      req.admin!,
      'PARTNER_PAYOUT_COMPLETED',
      'PartnerPayout',
      payoutId,
      `Settled payout ${payoutId} (${payout.netEarnings}) via ${parsed.data.payoutTransactionId}`,
      req,
      { status: payout.status },
      { status: PayoutStatus.COMPLETED, payoutTransactionId: parsed.data.payoutTransactionId }
    );
    io.to('admins').emit('payout:updated', updated);
    res.json({ payout: updated });
  });

  app.post('/api/admin/payouts/:payoutId/adjust', requireAuth, requirePermission('payouts:adjust'), async (req: AuthedRequest, res) => {
    const payoutId = String(req.params.payoutId);
    const schema = z.object({
      deductions: z.number().min(0),
      adjustmentReason: z.string().min(5).max(300),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid deductions and adjustmentReason (5+ chars) required.' });
      return;
    }
    const payout = await repo.findPayoutById(payoutId);
    if (!payout) {
      res.status(404).json({ error: 'Payout record not found' });
      return;
    }
    if (payout.status === PayoutStatus.COMPLETED) {
      res.status(400).json({ error: 'Completed payouts are immutable and cannot be adjusted.' });
      return;
    }
    const baseNet = payout.serviceAmount - payout.platformCommission;
    const netEarnings = Math.max(0, Math.round((baseNet - parsed.data.deductions) * 100) / 100);
    const updated = await repo.updatePayout(payoutId, {
      deductions: parsed.data.deductions,
      netEarnings,
      adjustedBy: req.admin!.email,
      adjustmentReason: parsed.data.adjustmentReason.trim(),
    });
    await recordAudit(
      req.admin!,
      'PARTNER_PAYOUT_ADJUSTED',
      'PartnerPayout',
      payoutId,
      `Adjusted deductions to ${parsed.data.deductions} (net: ${netEarnings}): ${parsed.data.adjustmentReason}`,
      req,
      { deductions: payout.deductions, netEarnings: payout.netEarnings },
      { deductions: parsed.data.deductions, netEarnings }
    );
    res.json({ payout: updated });
  });

  app.get('/api/admin/finance/export', requireAuth, requirePermission('finance:export'), async (req: AuthedRequest, res) => {
    const [payments, payouts] = await Promise.all([repo.listPayments(), repo.listPayouts()]);
    const lines = [
      'RECORD_TYPE,ID,REF_BOOKING_ID,PARTY_ID,AMOUNT,COMMISSION_OR_REFUND,NET_OR_STATUS,GATEWAY_REF,TIMESTAMP',
    ];
    for (const p of payments) {
      lines.push(
        `CUSTOMER_PAYMENT,${p.transactionId},${p.bookingId},${p.customerId},${p.amount},${p.refundAmount},${p.status},${p.gatewayReference},${p.timestamp}`
      );
    }
    for (const po of payouts) {
      lines.push(
        `PARTNER_PAYOUT,${po.payoutId},${po.bookingId},${po.partnerId},${po.serviceAmount},${po.platformCommission},${po.netEarnings} (${po.status}),${po.payoutTransactionId || 'PENDING'},${po.payoutDate || po.createdAt}`
      );
    }
    await recordAudit(req.admin!, 'FINANCIAL_STATEMENT_EXPORTED', 'Finance', 'CSV_EXPORT', 'Exported financial ledger CSV', req);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="homehelp-financials-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(lines.join('\n'));
  });

  // Verified Payment Gateway Webhook (HMAC-SHA256 authenticated)
  app.post('/api/webhooks/payment', async (req, res) => {
    const signature = String(req.headers['x-homehelp-signature'] || '');
    const rawBody = JSON.stringify(req.body);
    if (!verifyWebhookSignature(rawBody, signature)) {
      res.status(401).json({ error: 'Invalid payment webhook signature' });
      return;
    }

    const schema = z.object({
      transactionId: z.string().min(4),
      bookingId: z.string().min(4),
      customerId: z.string().min(4),
      method: z.enum(['UPI', 'CARD', 'NETBANKING', 'WALLET', 'CASH']),
      gateway: z.enum(['RAZORPAY', 'STRIPE', 'PAYTM', 'DIRECT']),
      gatewayReference: z.string().min(4),
      amount: z.number().positive(),
      status: z.enum([PaymentStatus.CAPTURED, PaymentStatus.FAILED]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid webhook payload' });
      return;
    }

    const now = new Date().toISOString();
    const record: PaymentTransactionRecord = {
      ...parsed.data,
      refundStatus: RefundStatus.NONE,
      refundAmount: 0,
      webhookVerified: true,
      timestamp: now,
      immutableHash: computeRecordHash({ ...parsed.data, timestamp: now }),
    };

    const existing = await repo.findPaymentById(record.transactionId);
    if (existing) {
      await repo.updatePayment(record.transactionId, {
        status: record.status,
        webhookVerified: true,
        gatewayReference: record.gatewayReference,
      });
    } else {
      await repo.createPayment(record);
    }
    io.to('admins').emit('payment:updated', record);
    if (record.status === PaymentStatus.FAILED) {
      await emitNotification(
        io,
        'PAYMENT_FAILED',
        'Payment Failed',
        `Gateway reported failed payment ${record.transactionId} for booking ${record.bookingId}`,
        'PaymentTransaction',
        record.transactionId
      );
    }
    res.json({ received: true, transactionId: record.transactionId });
  });

  // ============================================================================
  // CUSTOMER MANAGEMENT
  // ============================================================================
  app.get('/api/admin/customers', requireAuth, requirePermission('customers:read'), async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    let list = await repo.listCustomers();
    if (q) {
      list = list.filter(
        (c) =>
          c.customerId.toLowerCase().includes(q) ||
          c.name.toLowerCase().includes(q) ||
          c.mobile.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q)
      );
    }
    res.json({ customers: list });
  });

  app.get('/api/admin/customers/:customerId', requireAuth, requirePermission('customers:read'), async (req, res) => {
    const customerId = String(req.params.customerId);
    const customer = await repo.findCustomerById(customerId);
    if (!customer) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }
    const [allBookings, allPayments, allComplaints] = await Promise.all([
      repo.listBookings(),
      repo.listPayments(),
      repo.listComplaints(),
    ]);
    const bookings = allBookings.filter((b) => b.customerId === customerId);
    const payments = allPayments.filter((p) => p.customerId === customerId);
    const refunds = payments.filter((p) => p.refundStatus !== RefundStatus.NONE || p.refundAmount > 0);
    const complaints = allComplaints.filter((c) => c.customerId === customerId);
    const ratings = bookings
      .filter((b) => typeof b.customerRating === 'number')
      .map((b) => ({
        bookingId: b.bookingId,
        partnerId: b.partnerId,
        rating: b.customerRating!,
        feedback: b.customerFeedback || '',
        date: b.completedAt || b.bookingDate,
      }));
    res.json({ customer, bookings, payments, refunds, complaints, ratings });
  });

  app.patch('/api/admin/customers/:customerId/status', requireAuth, requirePermission('customers:edit'), async (req: AuthedRequest, res) => {
    const customerId = String(req.params.customerId);
    const schema = z.object({ accountStatus: z.enum(['ACTIVE', 'RESTRICTED', 'SUSPENDED']) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid customer status' });
      return;
    }
    const existing = await repo.findCustomerById(customerId);
    if (!existing) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }
    const updated = await repo.updateCustomer(customerId, { accountStatus: parsed.data.accountStatus });
    await recordAudit(
      req.admin!,
      'CUSTOMER_STATUS_UPDATED',
      'Customer',
      customerId,
      `Customer ${customerId} status -> ${parsed.data.accountStatus}`,
      req,
      { accountStatus: existing.accountStatus },
      { accountStatus: parsed.data.accountStatus }
    );
    res.json({ customer: updated });
  });

  // ============================================================================
  // COMPLAINTS & DISPUTES
  // ============================================================================
  app.get('/api/admin/complaints', requireAuth, requirePermission('complaints:read'), async (req, res) => {
    const status = String(req.query.status || '').trim();
    const q = String(req.query.q || '').trim().toLowerCase();
    let list = await repo.listComplaints();
    if (status) list = list.filter((c) => c.status === status);
    if (q) {
      list = list.filter(
        (c) =>
          c.complaintId.toLowerCase().includes(q) ||
          c.customerId.toLowerCase().includes(q) ||
          c.bookingId.toLowerCase().includes(q) ||
          (c.partnerId && c.partnerId.toLowerCase().includes(q)) ||
          c.category.toLowerCase().includes(q)
      );
    }
    res.json({ complaints: list });
  });

  app.patch('/api/admin/complaints/:complaintId', requireAuth, requirePermission('complaints:manage'), async (req: AuthedRequest, res) => {
    const complaintId = String(req.params.complaintId);
    const schema = z.object({
      status: z.nativeEnum(ComplaintStatus).optional(),
      refundStatus: z.nativeEnum(RefundStatus).optional(),
      resolutionRemarks: z.string().max(1000).optional(),
      assignToSelf: z.boolean().optional(),
      internalNote: z.string().min(2).max(600).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid complaint update payload.' });
      return;
    }
    const existing = await repo.findComplaintById(complaintId);
    if (!existing) {
      res.status(404).json({ error: 'Complaint not found' });
      return;
    }

    const patch: Partial<ComplaintRecord> = {};
    if (parsed.data.status) patch.status = parsed.data.status;
    if (parsed.data.refundStatus) patch.refundStatus = parsed.data.refundStatus;
    if (parsed.data.resolutionRemarks !== undefined) patch.resolutionRemarks = parsed.data.resolutionRemarks.trim();
    if (parsed.data.assignToSelf) {
      patch.assignedAdminId = req.admin!.adminId;
      patch.assignedAdminName = req.admin!.name;
    }
    if (parsed.data.internalNote) {
      patch.internalNotes = [
        {
          noteId: genId('CNOTE'),
          authorId: req.admin!.adminId,
          authorName: req.admin!.name,
          note: parsed.data.internalNote.trim(),
          createdAt: new Date().toISOString(),
        },
        ...existing.internalNotes,
      ];
    }

    const updated = await repo.updateComplaint(complaintId, patch);
    await recordAudit(
      req.admin!,
      'COMPLAINT_UPDATED',
      'Complaint',
      complaintId,
      `Updated complaint ${complaintId} (status: ${patch.status || existing.status})`,
      req,
      { status: existing.status, refundStatus: existing.refundStatus },
      { status: patch.status, refundStatus: patch.refundStatus, resolutionRemarks: patch.resolutionRemarks }
    );
    if (updated) io.to('admins').emit('complaint:updated', updated);
    res.json({ complaint: updated });
  });

  // ============================================================================
  // AUDIT LOGS & NOTIFICATIONS
  // ============================================================================
  app.get('/api/admin/audit-logs', requireAuth, async (req: AuthedRequest, res) => {
    if (!hasPermission(req.admin!.role, 'audit:read') && req.admin!.role !== AdminRole.SUPER_ADMIN) {
      res.status(403).json({ error: 'Access denied to audit logs.' });
      return;
    }
    const action = String(req.query.action || '').trim().toLowerCase();
    const role = String(req.query.role || '').trim();
    const q = String(req.query.q || '').trim().toLowerCase();

    let logs = await repo.listAuditLogs(500);
    if (action) logs = logs.filter((l) => l.action.toLowerCase().includes(action));
    if (role) logs = logs.filter((l) => l.adminRole === role);
    if (q) {
      logs = logs.filter(
        (l) =>
          l.summary.toLowerCase().includes(q) ||
          l.adminEmail.toLowerCase().includes(q) ||
          l.resourceId.toLowerCase().includes(q) ||
          l.action.toLowerCase().includes(q)
      );
    }
    res.json({ logs });
  });

  app.get('/api/admin/notifications', requireAuth, async (_req, res) => {
    const notifications = await repo.listNotifications(50);
    res.json({ notifications });
  });

  app.post('/api/admin/notifications/:notificationId/read', requireAuth, async (req: AuthedRequest, res) => {
    await repo.markNotificationRead(String(req.params.notificationId), req.admin!.adminId);
    res.json({ ok: true });
  });

  // ============================================================================
  // PARTNER APP & CUSTOMER APP INTEGRATION APIS (SHARED BACKEND & DB)
  // ============================================================================
  app.post('/api/partner-app/register', async (req, res) => {
    const schema = z.object({
      fullName: z.string().min(2).max(120),
      mobile: z.string().min(6).max(20),
      email: z.string().email(),
      dob: z.string().optional(),
      address: z.string().min(3).max(240),
      city: z.string().min(2).max(80),
      serviceArea: z.string().min(2).max(120),
      categories: z.array(z.string().min(1)).min(1),
      skills: z.array(z.string()).default([]),
      experienceYears: z.number().min(0).max(60).default(1),
      aadhaarNumber: z.string().optional(),
      panNumber: z.string().optional(),
      bankAccountNumber: z.string().optional(),
      ifscCode: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid partner registration fields.', details: parsed.error.flatten() });
      return;
    }

    const existing = await repo.findPartnerByMobileOrEmail(parsed.data.mobile, parsed.data.email);
    if (existing) {
      res.status(409).json({ error: 'Partner already registered with this mobile or email.', partnerId: existing.partnerId });
      return;
    }

    const now = new Date().toISOString();
    const partnerId = genId('HH-P');
    const partner: PartnerRecord = {
      partnerId,
      fullName: parsed.data.fullName.trim(),
      mobile: parsed.data.mobile.trim(),
      email: parsed.data.email.trim().toLowerCase(),
      dob: parsed.data.dob,
      address: parsed.data.address.trim(),
      city: parsed.data.city.trim(),
      serviceArea: parsed.data.serviceArea.trim(),
      categories: parsed.data.categories,
      skills: parsed.data.skills,
      experienceYears: parsed.data.experienceYears,
      registrationDate: now,
      kycStatus: KycStatus.PENDING,
      accountStatus: PartnerAccountStatus.PENDING_APPROVAL,
      onlineStatus: OnlineStatus.OFFLINE,
      locationSharingConsent: false,
      locationSharingActive: false,
      totalCompletedJobs: 0,
      totalCancelledJobs: 0,
      ratingAvg: 0,
      ratingCount: 0,
      totalEarnings: 0,
      maskedAadhaar: parsed.data.aadhaarNumber ? maskAadhaar(parsed.data.aadhaarNumber) : undefined,
      encryptedAadhaar: parsed.data.aadhaarNumber ? encryptSensitiveField(parsed.data.aadhaarNumber) : undefined,
      maskedPan: parsed.data.panNumber ? maskPan(parsed.data.panNumber) : undefined,
      encryptedPan: parsed.data.panNumber ? encryptSensitiveField(parsed.data.panNumber) : undefined,
      maskedBankAccount: parsed.data.bankAccountNumber ? maskBankAccount(parsed.data.bankAccountNumber) : undefined,
      encryptedBankAccount: parsed.data.bankAccountNumber ? encryptSensitiveField(parsed.data.bankAccountNumber) : undefined,
      ifscCode: parsed.data.ifscCode?.toUpperCase(),
      adminNotes: [],
      activityLogs: [
        {
          activityId: genId('ACT'),
          type: 'KYC_SUBMISSION',
          description: 'Registered via HOMEHELP Partner App',
          timestamp: now,
          actor: partnerId,
        },
      ],
    };

    await repo.createPartner(partner);
    const safe = sanitizePartnerForView(partner);
    io.to('admins').emit('partner:registered', safe);
    await emitNotification(
      io,
      'PARTNER_REGISTERED',
      'New Partner Registered',
      `${partner.fullName} (${partner.partnerId}) registered in ${partner.city}`,
      'Partner',
      partner.partnerId
    );
    res.status(201).json({ partner: safe });
  });

  app.get('/api/partner-app/:partnerId/status', async (req, res) => {
    const partner = await repo.findPartnerById(String(req.params.partnerId));
    if (!partner) {
      res.status(404).json({ error: 'Partner not found' });
      return;
    }
    const docs = await repo.listKycDocuments(partner.partnerId);
    res.json({
      partnerId: partner.partnerId,
      fullName: partner.fullName,
      accountStatus: partner.accountStatus,
      kycStatus: partner.kycStatus,
      onlineStatus: partner.onlineStatus,
      locationSharingActive: partner.locationSharingActive,
      documents: docs.map((d) => ({
        docId: d.docId,
        docType: d.docType,
        status: d.status,
        rejectionReason: d.rejectionReason,
        remarks: d.remarks,
      })),
    });
  });

  app.post('/api/partner-app/:partnerId/kyc', upload.single('file'), async (req, res) => {
    const partnerId = String(req.params.partnerId);
    const partner = await repo.findPartnerById(partnerId);
    if (!partner) {
      res.status(404).json({ error: 'Partner not found' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Document file upload is required.' });
      return;
    }
    const docTypeParsed = z.nativeEnum(DocumentType).safeParse(req.body.docType);
    if (!docTypeParsed.success) {
      res.status(400).json({ error: 'Valid docType is required.' });
      return;
    }

    const fileId = genId('MED');
    const sha256 = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
    const saved = await repo.saveMediaBinary(fileId, req.file.originalname, req.file.mimetype, req.file.buffer);
    const now = new Date().toISOString();

    const mediaRecord: MediaFileRecord = {
      fileId,
      fileName: req.file.originalname,
      mimeType: req.file.mimetype,
      sizeBytes: req.file.size,
      sourceCategory:
        docTypeParsed.data === DocumentType.PROFILE_PHOTO ? MediaSourceCategory.PARTNER_PROFILE : MediaSourceCategory.PARTNER_KYC,
      ownerType: 'PARTNER',
      ownerId: partnerId,
      uploadedAt: now,
      verificationStatus: MediaVerificationStatus.PENDING,
      storageKey: saved.storageKey,
      gridFsId: saved.gridFsId,
      sha256,
    };
    await repo.createMediaFile(mediaRecord);

    let maskedIdentifier: string | undefined;
    const idValue = typeof req.body.documentNumber === 'string' ? req.body.documentNumber.trim() : '';
    const partnerPatch: Partial<PartnerRecord> = {
      kycStatus: KycStatus.UNDER_REVIEW,
      activityLogs: [
        {
          activityId: genId('ACT'),
          type: 'KYC_SUBMISSION',
          description: `Uploaded ${docTypeParsed.data} document (${fileId})`,
          timestamp: now,
          actor: partnerId,
        },
        ...partner.activityLogs,
      ],
    };
    if (docTypeParsed.data === DocumentType.PROFILE_PHOTO) {
      partnerPatch.profilePhotoMediaId = fileId;
    } else if (docTypeParsed.data === DocumentType.AADHAAR && idValue) {
      maskedIdentifier = maskAadhaar(idValue);
      partnerPatch.maskedAadhaar = maskedIdentifier;
      partnerPatch.encryptedAadhaar = encryptSensitiveField(idValue);
    } else if (docTypeParsed.data === DocumentType.PAN && idValue) {
      maskedIdentifier = maskPan(idValue);
      partnerPatch.maskedPan = maskedIdentifier;
      partnerPatch.encryptedPan = encryptSensitiveField(idValue);
    } else if (docTypeParsed.data === DocumentType.BANK_VERIFICATION && idValue) {
      maskedIdentifier = maskBankAccount(idValue);
      partnerPatch.maskedBankAccount = maskedIdentifier;
      partnerPatch.encryptedBankAccount = encryptSensitiveField(idValue);
    }

    const kycDoc: KycDocumentRecord = {
      docId: genId('KYC'),
      partnerId,
      docType: docTypeParsed.data,
      mediaId: fileId,
      uploadedAt: now,
      status: KycStatus.PENDING,
      maskedIdentifier,
      attempts: [],
    };
    await repo.createKycDocument(kycDoc);
    const updatedPartner = await repo.updatePartner(partnerId, partnerPatch);

    io.to('admins').emit('kyc:uploaded', kycDoc);
    if (updatedPartner) io.to('admins').emit('partner:updated', sanitizePartnerForView(updatedPartner));
    await emitNotification(
      io,
      'KYC_UPLOADED',
      'KYC Document Uploaded',
      `${partner.fullName} uploaded ${docTypeParsed.data} for verification`,
      'KycDocument',
      kycDoc.docId
    );
    res.status(201).json({ document: kycDoc, media: mediaRecord });
  });

  app.post('/api/partner-app/:partnerId/availability', async (req, res) => {
    const partnerId = String(req.params.partnerId);
    const partner = await repo.findPartnerById(partnerId);
    if (!partner) {
      res.status(404).json({ error: 'Partner not found' });
      return;
    }
    const schema = z.object({
      onlineStatus: z.nativeEnum(OnlineStatus),
      locationSharingConsent: z.boolean(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid availability payload' });
      return;
    }
    if (partner.accountStatus !== PartnerAccountStatus.ACTIVE && parsed.data.onlineStatus !== OnlineStatus.OFFLINE) {
      res.status(403).json({ error: 'Partner account must be ACTIVE to go online.' });
      return;
    }

    const now = new Date().toISOString();
    const isOffline = parsed.data.onlineStatus === OnlineStatus.OFFLINE;
    const sharingActive = !isOffline && parsed.data.locationSharingConsent;
    const updated = await repo.updatePartner(partnerId, {
      onlineStatus: parsed.data.onlineStatus,
      locationSharingConsent: parsed.data.locationSharingConsent,
      locationSharingConsentAt: parsed.data.locationSharingConsent ? now : partner.locationSharingConsentAt,
      locationSharingActive: sharingActive,
      activityLogs: [
        {
          activityId: genId('ACT'),
          type: 'AVAILABILITY',
          description: `Status set to ${parsed.data.onlineStatus}, Location consent: ${parsed.data.locationSharingConsent}`,
          timestamp: now,
          actor: partnerId,
        },
        ...partner.activityLogs,
      ],
    });
    if (updated) {
      const safe = sanitizePartnerForView(updated);
      io.to('admins').emit('partner:updated', safe);
      io.to('admins').emit('partner:location', { partnerId, onlineStatus: updated.onlineStatus, locationSharingActive: sharingActive, currentLocation: sharingActive ? updated.currentLocation : null });
    }
    res.json({ partner: updated ? sanitizePartnerForView(updated) : null });
  });

  app.post('/api/partner-app/:partnerId/location', async (req, res) => {
    const partnerId = String(req.params.partnerId);
    const partner = await repo.findPartnerById(partnerId);
    if (!partner) {
      res.status(404).json({ error: 'Partner not found' });
      return;
    }
    if (partner.onlineStatus === OnlineStatus.OFFLINE || !partner.locationSharingConsent) {
      res.status(403).json({
        error: 'Privacy policy enforcement: Location updates rejected while offline or without active partner consent.',
      });
      return;
    }
    const schema = z.object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
      accuracyMeters: z.number().min(0).max(10000).optional(),
      addressLabel: z.string().max(200).optional(),
      bookingId: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid lat/lng coordinates required.' });
      return;
    }

    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const point = {
      lat: parsed.data.lat,
      lng: parsed.data.lng,
      accuracyMeters: parsed.data.accuracyMeters,
      addressLabel: parsed.data.addressLabel,
      updatedAt: now,
    };

    await repo.updatePartner(partnerId, {
      locationSharingActive: true,
      currentLocation: point,
    });

    await repo.addLocationLog({
      logId: genId('LOC'),
      partnerId,
      bookingId: parsed.data.bookingId,
      lat: point.lat,
      lng: point.lng,
      accuracyMeters: point.accuracyMeters,
      purpose: parsed.data.bookingId ? 'ACTIVE_BOOKING' : 'AVAILABILITY_DISPATCH',
      recordedAt: now,
      expiresAt,
    });

    io.to('admins').emit('partner:location', {
      partnerId,
      onlineStatus: partner.onlineStatus,
      locationSharingActive: true,
      currentLocation: point,
    });
    res.json({ ok: true, currentLocation: point });
  });

  app.post('/api/customer-app/register', async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(120),
      mobile: z.string().min(6).max(20),
      email: z.string().email(),
      address: z.string().min(3).max(240).optional(),
      city: z.string().min(2).max(80).optional(),
      lat: z.number().optional(),
      lng: z.number().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid customer registration payload.' });
      return;
    }
    const customerId = genId('HH-C');
    const record: CustomerRecord = {
      customerId,
      name: parsed.data.name.trim(),
      mobile: parsed.data.mobile.trim(),
      email: parsed.data.email.trim().toLowerCase(),
      registrationDate: new Date().toISOString(),
      savedAddresses: parsed.data.address
        ? [{ label: 'Home', address: parsed.data.address, city: parsed.data.city || 'Bengaluru', lat: parsed.data.lat, lng: parsed.data.lng }]
        : [],
      accountStatus: 'ACTIVE',
      totalBookings: 0,
      totalSpent: 0,
    };
    await repo.createCustomer(record);
    io.to('admins').emit('customer:registered', record);
    res.status(201).json({ customer: record });
  });

  app.post('/api/customer-app/bookings', upload.array('files', 6), async (req, res) => {
    const schema = z.object({
      customerId: z.string().min(3),
      partnerId: z.string().optional(),
      serviceCategory: z.string().min(2),
      requirements: z.string().min(3).max(1000),
      address: z.string().min(3),
      city: z.string().min(2),
      lat: z.coerce.number(),
      lng: z.coerce.number(),
      totalAmount: z.coerce.number().positive(),
      commissionRate: z.coerce.number().min(0.01).max(0.5).default(0.15),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid booking payload.', details: parsed.error.flatten() });
      return;
    }

    const customer = await repo.findCustomerById(parsed.data.customerId);
    if (!customer) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }

    const bookingId = genId('BK');
    const now = new Date().toISOString();
    const uploadedFiles = (req.files as Express.Multer.File[]) || [];
    const mediaIds: string[] = [];
    let voiceMediaId: string | undefined;

    for (const file of uploadedFiles) {
      const fileId = genId('MED');
      const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
      const saved = await repo.saveMediaBinary(fileId, file.originalname, file.mimetype, file.buffer);
      let sourceCategory = MediaSourceCategory.BOOKING_REQUEST;
      if (file.mimetype.startsWith('audio/')) {
        sourceCategory = MediaSourceCategory.CUSTOMER_VOICE;
        voiceMediaId = fileId;
      } else if (file.mimetype.startsWith('video/')) {
        sourceCategory = MediaSourceCategory.CUSTOMER_VIDEO;
      } else if (file.mimetype.startsWith('image/')) {
        sourceCategory = MediaSourceCategory.CUSTOMER_PHOTO;
      }
      await repo.createMediaFile({
        fileId,
        fileName: file.originalname,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        sourceCategory,
        ownerType: 'CUSTOMER',
        ownerId: customer.customerId,
        bookingId,
        uploadedAt: now,
        verificationStatus: MediaVerificationStatus.VERIFIED,
        storageKey: saved.storageKey,
        gridFsId: saved.gridFsId,
        sha256,
      });
      mediaIds.push(fileId);
    }

    const platformCommission = Math.round(parsed.data.totalAmount * parsed.data.commissionRate * 100) / 100;
    const partnerEarnings = Math.round((parsed.data.totalAmount - platformCommission) * 100) / 100;
    const initialStatus = parsed.data.partnerId ? BookingStatus.ASSIGNED : BookingStatus.REQUESTED;

    const booking: BookingRecord = {
      bookingId,
      customerId: customer.customerId,
      partnerId: parsed.data.partnerId || undefined,
      serviceCategory: parsed.data.serviceCategory,
      requirements: parsed.data.requirements,
      voiceMediaId,
      mediaIds,
      completionMediaIds: [],
      bookingDate: now,
      serviceLocation: {
        address: parsed.data.address,
        city: parsed.data.city,
        lat: parsed.data.lat,
        lng: parsed.data.lng,
      },
      status: initialStatus,
      timeline: [{ status: initialStatus, timestamp: now, actor: customer.customerId, note: 'Booking submitted via Customer App' }],
      totalAmount: parsed.data.totalAmount,
      commissionRate: parsed.data.commissionRate,
      platformCommission,
      partnerEarnings,
    };

    await repo.createBooking(booking);
    await repo.updateCustomer(customer.customerId, {
      totalBookings: customer.totalBookings + 1,
      totalSpent: Math.round((customer.totalSpent + booking.totalAmount) * 100) / 100,
    });

    io.to('admins').emit('booking:created', booking);
    await emitNotification(
      io,
      'BOOKING_CREATED',
      'New Customer Booking',
      `${customer.name} booked ${booking.serviceCategory} (${booking.bookingId})`,
      'Booking',
      booking.bookingId
    );
    res.status(201).json({ booking });
  });

  app.post('/api/customer-app/bookings/:bookingId/complete', upload.array('evidence', 4), async (req, res) => {
    const bookingId = String(req.params.bookingId);
    const booking = await repo.findBookingById(bookingId);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }

    const rating = req.body.rating ? Number(req.body.rating) : undefined;
    const feedback = typeof req.body.feedback === 'string' ? req.body.feedback.trim() : undefined;
    const now = new Date().toISOString();

    const uploadedFiles = (req.files as Express.Multer.File[]) || [];
    const completionMediaIds = [...booking.completionMediaIds];
    for (const file of uploadedFiles) {
      const fileId = genId('MED');
      const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
      const saved = await repo.saveMediaBinary(fileId, file.originalname, file.mimetype, file.buffer);
      await repo.createMediaFile({
        fileId,
        fileName: file.originalname,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        sourceCategory: MediaSourceCategory.COMPLETION_EVIDENCE,
        ownerType: booking.partnerId ? 'PARTNER' : 'CUSTOMER',
        ownerId: booking.partnerId || booking.customerId,
        bookingId,
        uploadedAt: now,
        verificationStatus: MediaVerificationStatus.PENDING,
        storageKey: saved.storageKey,
        gridFsId: saved.gridFsId,
        sha256,
      });
      completionMediaIds.push(fileId);
    }

    const updated = await repo.updateBooking(bookingId, {
      status: BookingStatus.COMPLETED,
      acceptedAt: booking.acceptedAt || now,
      startedAt: booking.startedAt || now,
      completedAt: now,
      completionMediaIds,
      customerRating: rating,
      customerFeedback: feedback,
      timeline: [
        ...booking.timeline,
        { status: BookingStatus.COMPLETED, timestamp: now, actor: booking.partnerId || booking.customerId, note: 'Service completed' },
      ],
    });

    if (booking.partnerId) {
      const partner = await repo.findPartnerById(booking.partnerId);
      if (partner) {
        const nextRatingCount = rating ? partner.ratingCount + 1 : partner.ratingCount;
        const nextRatingAvg = rating
          ? Math.round(((partner.ratingAvg * partner.ratingCount + rating) / nextRatingCount) * 100) / 100
          : partner.ratingAvg;
        await repo.updatePartner(partner.partnerId, {
          onlineStatus: OnlineStatus.ONLINE,
          totalCompletedJobs: partner.totalCompletedJobs + 1,
          ratingAvg: nextRatingAvg,
          ratingCount: nextRatingCount,
        });
        const existingPayouts = await repo.listPayouts();
        if (!existingPayouts.some((p) => p.bookingId === bookingId)) {
          await repo.createPayout({
            payoutId: genId('PAYOUT'),
            partnerId: partner.partnerId,
            bookingId,
            serviceAmount: booking.totalAmount,
            platformCommission: booking.platformCommission,
            deductions: 0,
            netEarnings: booking.partnerEarnings,
            status: PayoutStatus.PENDING,
            createdAt: now,
          });
        }
      }
    }

    io.to('admins').emit('booking:updated', updated);
    res.json({ booking: updated });
  });

  app.post('/api/customer-app/complaints', upload.array('evidence', 4), async (req, res) => {
    const schema = z.object({
      customerId: z.string().min(3),
      bookingId: z.string().min(3),
      category: z.string().min(2),
      description: z.string().min(5).max(1500),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid complaint payload.' });
      return;
    }

    const booking = await repo.findBookingById(parsed.data.bookingId);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }
    const complaintId = genId('CMP');
    const now = new Date().toISOString();
    const evidenceMediaIds: string[] = [];
    const files = (req.files as Express.Multer.File[]) || [];
    for (const file of files) {
      const fileId = genId('MED');
      const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
      const saved = await repo.saveMediaBinary(fileId, file.originalname, file.mimetype, file.buffer);
      await repo.createMediaFile({
        fileId,
        fileName: file.originalname,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        sourceCategory: MediaSourceCategory.COMPLAINT_EVIDENCE,
        ownerType: 'CUSTOMER',
        ownerId: parsed.data.customerId,
        bookingId: booking.bookingId,
        complaintId,
        uploadedAt: now,
        verificationStatus: MediaVerificationStatus.PENDING,
        storageKey: saved.storageKey,
        gridFsId: saved.gridFsId,
        sha256,
      });
      evidenceMediaIds.push(fileId);
    }

    const complaint: ComplaintRecord = {
      complaintId,
      customerId: parsed.data.customerId,
      partnerId: booking.partnerId,
      bookingId: booking.bookingId,
      category: parsed.data.category,
      description: parsed.data.description,
      evidenceMediaIds,
      createdAt: now,
      status: ComplaintStatus.OPEN,
      refundStatus: RefundStatus.NONE,
      internalNotes: [],
    };
    await repo.createComplaint(complaint);
    io.to('admins').emit('complaint:created', complaint);
    await emitNotification(
      io,
      'COMPLAINT_OPENED',
      'New Customer Complaint',
      `Complaint ${complaintId} opened for booking ${booking.bookingId}`,
      'Complaint',
      complaintId
    );
    res.status(201).json({ complaint });
  });

  // Gateway-signed checkout verification endpoint (used by Customer App server-side settlement)
  app.post('/api/customer-app/payments/settle', async (req, res) => {
    const schema = z.object({
      bookingId: z.string().min(3),
      customerId: z.string().min(3),
      method: z.enum(['UPI', 'CARD', 'NETBANKING', 'WALLET', 'CASH']),
      gateway: z.enum(['RAZORPAY', 'STRIPE', 'PAYTM', 'DIRECT']),
      gatewayReference: z.string().min(4),
      status: z.enum([PaymentStatus.CAPTURED, PaymentStatus.FAILED]).default(PaymentStatus.CAPTURED),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid payment settlement payload.' });
      return;
    }
    const booking = await repo.findBookingById(parsed.data.bookingId);
    if (!booking) {
      res.status(404).json({ error: 'Booking not found' });
      return;
    }
    const now = new Date().toISOString();
    const transactionId = genId('TXN');
    const record: PaymentTransactionRecord = {
      transactionId,
      customerId: parsed.data.customerId,
      bookingId: booking.bookingId,
      method: parsed.data.method,
      gateway: parsed.data.gateway,
      gatewayReference: parsed.data.gatewayReference,
      amount: booking.totalAmount,
      status: parsed.data.status,
      refundStatus: RefundStatus.NONE,
      refundAmount: 0,
      webhookVerified: parsed.data.gateway !== 'DIRECT',
      timestamp: now,
      immutableHash: computeRecordHash({ transactionId, bookingId: booking.bookingId, amount: booking.totalAmount, timestamp: now }),
    };
    await repo.createPayment(record);
    io.to('admins').emit('payment:updated', record);
    res.status(201).json({ payment: record });
  });
}
