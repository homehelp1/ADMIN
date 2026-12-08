import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoModels } from './models.ts';
import { decryptBuffer, encryptBuffer } from './security.ts';
import {
  AdminUserRecord,
  AuditLogRecord,
  BookingRecord,
  ComplaintRecord,
  CustomerRecord,
  KycDocumentRecord,
  MediaFileRecord,
  NotificationRecord,
  PartnerLocationLogRecord,
  PartnerPayoutRecord,
  PartnerRecord,
  PaymentTransactionRecord,
} from './types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'homehelp-db.json');
const VAULT_DIR = path.join(DATA_DIR, 'vault');

interface LocalStoreShape {
  admins: AdminUserRecord[];
  partners: PartnerRecord[];
  locationLogs: PartnerLocationLogRecord[];
  kycDocuments: KycDocumentRecord[];
  mediaFiles: MediaFileRecord[];
  customers: CustomerRecord[];
  bookings: BookingRecord[];
  payments: PaymentTransactionRecord[];
  payouts: PartnerPayoutRecord[];
  complaints: ComplaintRecord[];
  auditLogs: AuditLogRecord[];
  notifications: NotificationRecord[];
}

const EMPTY_STORE: LocalStoreShape = {
  admins: [],
  partners: [],
  locationLogs: [],
  kycDocuments: [],
  mediaFiles: [],
  customers: [],
  bookings: [],
  payments: [],
  payouts: [],
  complaints: [],
  auditLogs: [],
  notifications: [],
};

function ensureLocalDirs(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(VAULT_DIR)) fs.mkdirSync(VAULT_DIR, { recursive: true });
}

function readLocalStore(): LocalStoreShape {
  ensureLocalDirs();
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify(EMPTY_STORE, null, 2), 'utf8');
    return structuredClone(EMPTY_STORE);
  }
  const raw = fs.readFileSync(DB_FILE, 'utf8');
  const parsed = JSON.parse(raw) as Partial<LocalStoreShape>;
  const store: LocalStoreShape = {
    admins: parsed.admins ?? [],
    partners: parsed.partners ?? [],
    locationLogs: parsed.locationLogs ?? [],
    kycDocuments: parsed.kycDocuments ?? [],
    mediaFiles: parsed.mediaFiles ?? [],
    customers: parsed.customers ?? [],
    bookings: parsed.bookings ?? [],
    payments: parsed.payments ?? [],
    payouts: parsed.payouts ?? [],
    complaints: parsed.complaints ?? [],
    auditLogs: parsed.auditLogs ?? [],
    notifications: parsed.notifications ?? [],
  };
  // Enforce retention policy on location logs
  const now = Date.now();
  store.locationLogs = store.locationLogs.filter((l) => new Date(l.expiresAt).getTime() > now);
  return store;
}

function writeLocalStore(store: LocalStoreShape): void {
  ensureLocalDirs();
  const tmpFile = `${DB_FILE}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

function stripMongoInternal<T extends Record<string, unknown>>(doc: T | null): T | null {
  if (!doc) return null;
  const obj = { ...doc };
  delete obj._id;
  delete obj.__v;
  return obj as T;
}

function stripMongoList<T extends Record<string, unknown>>(docs: T[]): T[] {
  return docs.map((d) => stripMongoInternal(d) as T);
}

export class HomehelpRepository {
  public isMongoConnected = false;
  public mongoError: string | null = null;
  public egressIp: string | null = null;
  private gridFsBucket: mongoose.mongo.GridFSBucket | null = null;
  private listenersAttached = false;

  private async detectEgressIp(): Promise<void> {
    if (this.egressIp) return;
    try {
      const resp = await fetch('https://api.ipify.org', { signal: AbortSignal.timeout(1500) });
      if (resp.ok) {
        const ip = (await resp.text()).trim();
        if (ip && ip.length <= 45) {
          this.egressIp = ip;
        }
      }
    } catch {
      // Optional diagnostic lookup
    }
  }

  private attachMongooseListeners(): void {
    if (this.listenersAttached) return;
    this.listenersAttached = true;
    mongoose.connection.on('error', (err) => {
      const msg = err instanceof Error ? err.message : 'MongoDB connection error';
      this.mongoError = msg;
      this.isMongoConnected = false;
      console.log('[HOMEHELP DB] MongoDB connection notice:', msg);
    });
    mongoose.connection.on('disconnected', () => {
      if (this.isMongoConnected) {
        this.isMongoConnected = false;
        this.gridFsBucket = null;
        console.log('[HOMEHELP DB] MongoDB disconnected; active storage: encrypted local vault');
      }
    });
  }

  async init(): Promise<void> {
    this.attachMongooseListeners();
    const uri = process.env.MONGODB_URI?.trim();
    if (uri) {
      try {
        if (mongoose.connection.readyState === 1 || mongoose.connection.readyState === 2) {
          await mongoose.disconnect().catch(() => {});
        }
        await mongoose.connect(uri, {
          serverSelectionTimeoutMS: 6000,
          connectTimeoutMS: 6000,
          family: 4,
          dbName: process.env.MONGODB_DB_NAME?.trim() || 'homehelp',
        });
        this.isMongoConnected = true;
        this.mongoError = null;
        if (mongoose.connection.db) {
          this.gridFsBucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, {
            bucketName: 'homehelp_media',
          });
        }
        console.log('[HOMEHELP DB] Connected to MongoDB + GridFSBucket');
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to connect to MongoDB Atlas';
        this.isMongoConnected = false;
        this.mongoError = msg;
        await this.detectEgressIp();
        console.log(
          `[HOMEHELP DB] MongoDB Atlas unreachable (${this.egressIp ? `egress IP ${this.egressIp}` : 'check Atlas Network Access'}); active storage: encrypted local vault`
        );
      }
    } else {
      this.mongoError = null;
      console.log('[HOMEHELP DB] MONGODB_URI not set — using encrypted local persistence vault in ./data');
    }
    ensureLocalDirs();
    readLocalStore();
    this.isMongoConnected = false;
  }

  getStorageInfo(): {
    engine: 'mongodb' | 'local_vault';
    mediaBackend: 'gridfs' | 'aes256_vault';
    mongoError: string | null;
    egressIp: string | null;
  } {
    return {
      engine: this.isMongoConnected ? 'mongodb' : 'local_vault',
      mediaBackend: this.isMongoConnected ? 'gridfs' : 'aes256_vault',
      mongoError: this.mongoError,
      egressIp: this.egressIp,
    };
  }

  // ---- Admins ----
  async countAdmins(): Promise<number> {
    if (this.isMongoConnected) {
      return MongoModels.AdminUser.countDocuments();
    }
    return readLocalStore().admins.length;
  }

  async listAdmins(): Promise<AdminUserRecord[]> {
    if (this.isMongoConnected) {
      const docs = await MongoModels.AdminUser.find().lean();
      return stripMongoList(docs) as unknown as AdminUserRecord[];
    }
    return readLocalStore().admins;
  }

  async findAdminByEmail(email: string): Promise<AdminUserRecord | null> {
    const normalized = email.trim().toLowerCase();
    if (this.isMongoConnected) {
      const doc = await MongoModels.AdminUser.findOne({ email: normalized }).lean();
      return stripMongoInternal(doc as unknown as Record<string, unknown>) as unknown as AdminUserRecord | null;
    }
    return readLocalStore().admins.find((a) => a.email.toLowerCase() === normalized) ?? null;
  }

  async findAdminById(adminId: string): Promise<AdminUserRecord | null> {
    if (this.isMongoConnected) {
      const doc = await MongoModels.AdminUser.findOne({ adminId }).lean();
      return stripMongoInternal(doc as unknown as Record<string, unknown>) as unknown as AdminUserRecord | null;
    }
    return readLocalStore().admins.find((a) => a.adminId === adminId) ?? null;
  }

  async createAdmin(record: AdminUserRecord): Promise<AdminUserRecord> {
    if (this.isMongoConnected) {
      await MongoModels.AdminUser.create(record);
      return record;
    }
    const store = readLocalStore();
    store.admins.push(record);
    writeLocalStore(store);
    return record;
  }

  async updateAdmin(adminId: string, patch: Partial<AdminUserRecord>): Promise<AdminUserRecord | null> {
    if (this.isMongoConnected) {
      const doc = await MongoModels.AdminUser.findOneAndUpdate({ adminId }, { $set: patch }, { new: true }).lean();
      return stripMongoInternal(doc as unknown as Record<string, unknown>) as unknown as AdminUserRecord | null;
    }
    const store = readLocalStore();
    const idx = store.admins.findIndex((a) => a.adminId === adminId);
    if (idx === -1) return null;
    store.admins[idx] = { ...store.admins[idx], ...patch };
    writeLocalStore(store);
    return store.admins[idx];
  }

  // ---- Partners ----
  async listPartners(): Promise<PartnerRecord[]> {
    if (this.isMongoConnected) {
      const docs = await MongoModels.Partner.find().sort({ registrationDate: -1 }).lean();
      return stripMongoList(docs) as unknown as PartnerRecord[];
    }
    return [...readLocalStore().partners].sort((a, b) => b.registrationDate.localeCompare(a.registrationDate));
  }

  async findPartnerById(partnerId: string): Promise<PartnerRecord | null> {
    if (this.isMongoConnected) {
      const doc = await MongoModels.Partner.findOne({ partnerId }).lean();
      return stripMongoInternal(doc as unknown as Record<string, unknown>) as unknown as PartnerRecord | null;
    }
    return readLocalStore().partners.find((p) => p.partnerId === partnerId) ?? null;
  }

  async findPartnerByMobileOrEmail(mobile: string, email: string): Promise<PartnerRecord | null> {
    const cleanEmail = email.trim().toLowerCase();
    if (this.isMongoConnected) {
      const doc = await MongoModels.Partner.findOne({
        $or: [{ mobile }, { email: cleanEmail }],
      }).lean();
      return stripMongoInternal(doc as unknown as Record<string, unknown>) as unknown as PartnerRecord | null;
    }
    return (
      readLocalStore().partners.find((p) => p.mobile === mobile || p.email.toLowerCase() === cleanEmail) ?? null
    );
  }

  async createPartner(record: PartnerRecord): Promise<PartnerRecord> {
    if (this.isMongoConnected) {
      await MongoModels.Partner.create(record);
      return record;
    }
    const store = readLocalStore();
    store.partners.push(record);
    writeLocalStore(store);
    return record;
  }

  async updatePartner(partnerId: string, patch: Partial<PartnerRecord>): Promise<PartnerRecord | null> {
    if (this.isMongoConnected) {
      const doc = await MongoModels.Partner.findOneAndUpdate({ partnerId }, { $set: patch }, { new: true }).lean();
      return stripMongoInternal(doc as unknown as Record<string, unknown>) as unknown as PartnerRecord | null;
    }
    const store = readLocalStore();
    const idx = store.partners.findIndex((p) => p.partnerId === partnerId);
    if (idx === -1) return null;
    store.partners[idx] = { ...store.partners[idx], ...patch };
    writeLocalStore(store);
    return store.partners[idx];
  }

  // ---- Partner Location History ----
  async addLocationLog(log: PartnerLocationLogRecord): Promise<void> {
    if (this.isMongoConnected) {
      await MongoModels.PartnerLocationLog.create({
        ...log,
        expiresAtDate: new Date(log.expiresAt),
      });
      return;
    }
    const store = readLocalStore();
    store.locationLogs.push(log);
    writeLocalStore(store);
  }

  async listLocationHistory(partnerId: string, limit = 200): Promise<PartnerLocationLogRecord[]> {
    if (this.isMongoConnected) {
      const docs = await MongoModels.PartnerLocationLog.find({ partnerId })
        .sort({ recordedAt: -1 })
        .limit(limit)
        .lean();
      return stripMongoList(docs) as unknown as PartnerLocationLogRecord[];
    }
    return readLocalStore()
      .locationLogs.filter((l) => l.partnerId === partnerId)
      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
      .slice(0, limit);
  }

  async purgeLocationHistory(partnerId: string): Promise<number> {
    if (this.isMongoConnected) {
      const res = await MongoModels.PartnerLocationLog.deleteMany({ partnerId });
      return res.deletedCount ?? 0;
    }
    const store = readLocalStore();
    const before = store.locationLogs.length;
    store.locationLogs = store.locationLogs.filter((l) => l.partnerId !== partnerId);
    writeLocalStore(store);
    return before - store.locationLogs.length;
  }

  // ---- KYC Documents ----
  async listKycDocuments(partnerId?: string): Promise<KycDocumentRecord[]> {
    if (this.isMongoConnected) {
      const query = partnerId ? { partnerId } : {};
      const docs = await MongoModels.KycDocument.find(query).sort({ uploadedAt: -1 }).lean();
      return stripMongoList(docs) as unknown as KycDocumentRecord[];
    }
    const all = readLocalStore().kycDocuments;
    const filtered = partnerId ? all.filter((d) => d.partnerId === partnerId) : all;
    return [...filtered].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  }

  async findKycDocumentById(docId: string): Promise<KycDocumentRecord | null> {
    if (this.isMongoConnected) {
      const doc = await MongoModels.KycDocument.findOne({ docId }).lean();
      return stripMongoInternal(doc as unknown as Record<string, unknown>) as unknown as KycDocumentRecord | null;
    }
    return readLocalStore().kycDocuments.find((d) => d.docId === docId) ?? null;
  }

  async createKycDocument(doc: KycDocumentRecord): Promise<KycDocumentRecord> {
    if (this.isMongoConnected) {
      await MongoModels.KycDocument.create(doc);
      return doc;
    }
    const store = readLocalStore();
    store.kycDocuments.push(doc);
    writeLocalStore(store);
    return doc;
  }

  async updateKycDocument(docId: string, patch: Partial<KycDocumentRecord>): Promise<KycDocumentRecord | null> {
    if (this.isMongoConnected) {
      const doc = await MongoModels.KycDocument.findOneAndUpdate({ docId }, { $set: patch }, { new: true }).lean();
      return stripMongoInternal(doc as unknown as Record<string, unknown>) as unknown as KycDocumentRecord | null;
    }
    const store = readLocalStore();
    const idx = store.kycDocuments.findIndex((d) => d.docId === docId);
    if (idx === -1) return null;
    store.kycDocuments[idx] = { ...store.kycDocuments[idx], ...patch };
    writeLocalStore(store);
    return store.kycDocuments[idx];
  }

  // ---- Media Vault (GridFS or Encrypted Disk) ----
  async saveMediaBinary(fileId: string, fileName: string, mimeType: string, rawBuffer: Buffer): Promise<{ storageKey: string; gridFsId?: string }> {
    const encrypted = encryptBuffer(rawBuffer);
    if (this.isMongoConnected && this.gridFsBucket) {
      const uploadStream = this.gridFsBucket.openUploadStream(fileId, {
        metadata: { fileId, fileName, mimeType, encrypted: true },
      });
      await new Promise<void>((resolve, reject) => {
        uploadStream.on('finish', () => resolve());
        uploadStream.on('error', reject);
        uploadStream.end(encrypted);
      });
      return { storageKey: `gridfs:${fileId}`, gridFsId: String(uploadStream.id) };
    }
    ensureLocalDirs();
    if (!/^[a-zA-Z0-9_-]{6,64}$/.test(fileId)) {
      throw new Error('Invalid fileId');
    }
    const targetPath = path.resolve(VAULT_DIR, `${fileId}.enc`);
    if (!targetPath.startsWith(VAULT_DIR + path.sep)) {
      throw new Error('Invalid storage path');
    }
    fs.writeFileSync(targetPath, encrypted);
    return { storageKey: `vault:${fileId}.enc` };
  }

  async readMediaBinary(record: MediaFileRecord): Promise<Buffer> {
    if (this.isMongoConnected && this.gridFsBucket && record.gridFsId) {
      const objectId = new mongoose.Types.ObjectId(record.gridFsId);
      const chunks: Buffer[] = [];
      const downloadStream = this.gridFsBucket.openDownloadStream(objectId);
      await new Promise<void>((resolve, reject) => {
        downloadStream.on('data', (chunk: Buffer) => chunks.push(chunk));
        downloadStream.on('end', () => resolve());
        downloadStream.on('error', reject);
      });
      return decryptBuffer(Buffer.concat(chunks));
    }
    if (!/^[a-zA-Z0-9_-]{6,64}$/.test(record.fileId)) {
      throw new Error('Invalid fileId');
    }
    const targetPath = path.resolve(VAULT_DIR, `${record.fileId}.enc`);
    if (!targetPath.startsWith(VAULT_DIR + path.sep) || !fs.existsSync(targetPath)) {
      throw new Error('Media binary not found in vault');
    }
    const encrypted = fs.readFileSync(targetPath);
    return decryptBuffer(encrypted);
  }

  async listMediaFiles(): Promise<MediaFileRecord[]> {
    if (this.isMongoConnected) {
      const docs = await MongoModels.MediaFile.find().sort({ uploadedAt: -1 }).lean();
      return stripMongoList(docs) as unknown as MediaFileRecord[];
    }
    return [...readLocalStore().mediaFiles].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  }

  async findMediaFileById(fileId: string): Promise<MediaFileRecord | null> {
    if (this.isMongoConnected) {
      const doc = await MongoModels.MediaFile.findOne({ fileId }).lean();
      return stripMongoInternal(doc as unknown as Record<string, unknown>) as unknown as MediaFileRecord | null;
    }
    return readLocalStore().mediaFiles.find((m) => m.fileId === fileId) ?? null;
  }

  async createMediaFile(record: MediaFileRecord): Promise<MediaFileRecord> {
    if (this.isMongoConnected) {
      await MongoModels.MediaFile.create(record);
      return record;
    }
    const store = readLocalStore();
    store.mediaFiles.push(record);
    writeLocalStore(store);
    return record;
  }

  async updateMediaFile(fileId: string, patch: Partial<MediaFileRecord>): Promise<MediaFileRecord | null> {
    if (this.isMongoConnected) {
      const doc = await MongoModels.MediaFile.findOneAndUpdate({ fileId }, { $set: patch }, { new: true }).lean();
      return stripMongoInternal(doc as unknown as Record<string, unknown>) as unknown as MediaFileRecord | null;
    }
    const store = readLocalStore();
    const idx = store.mediaFiles.findIndex((m) => m.fileId === fileId);
    if (idx === -1) return null;
    store.mediaFiles[idx] = { ...store.mediaFiles[idx], ...patch };
    writeLocalStore(store);
    return store.mediaFiles[idx];
  }

  // ---- Customers ----
  async listCustomers(): Promise<CustomerRecord[]> {
    if (this.isMongoConnected) {
      const docs = await MongoModels.Customer.find().sort({ registrationDate: -1 }).lean();
      return stripMongoList(docs) as unknown as CustomerRecord[];
    }
    return [...readLocalStore().customers].sort((a, b) => b.registrationDate.localeCompare(a.registrationDate));
  }

  async findCustomerById(customerId: string): Promise<CustomerRecord | null> {
    if (this.isMongoConnected) {
      const doc = await MongoModels.Customer.findOne({ customerId }).lean();
      return stripMongoInternal(doc as unknown as Record<string, unknown>) as unknown as CustomerRecord | null;
    }
    return readLocalStore().customers.find((c) => c.customerId === customerId) ?? null;
  }

  async createCustomer(record: CustomerRecord): Promise<CustomerRecord> {
    if (this.isMongoConnected) {
      await MongoModels.Customer.create(record);
      return record;
    }
    const store = readLocalStore();
    store.customers.push(record);
    writeLocalStore(store);
    return record;
  }

  async updateCustomer(customerId: string, patch: Partial<CustomerRecord>): Promise<CustomerRecord | null> {
    if (this.isMongoConnected) {
      const doc = await MongoModels.Customer.findOneAndUpdate({ customerId }, { $set: patch }, { new: true }).lean();
      return stripMongoInternal(doc as unknown as Record<string, unknown>) as unknown as CustomerRecord | null;
    }
    const store = readLocalStore();
    const idx = store.customers.findIndex((c) => c.customerId === customerId);
    if (idx === -1) return null;
    store.customers[idx] = { ...store.customers[idx], ...patch };
    writeLocalStore(store);
    return store.customers[idx];
  }

  // ---- Bookings ----
  async listBookings(): Promise<BookingRecord[]> {
    if (this.isMongoConnected) {
      const docs = await MongoModels.Booking.find().sort({ bookingDate: -1 }).lean();
      return stripMongoList(docs) as unknown as BookingRecord[];
    }
    return [...readLocalStore().bookings].sort((a, b) => b.bookingDate.localeCompare(a.bookingDate));
  }

  async findBookingById(bookingId: string): Promise<BookingRecord | null> {
    if (this.isMongoConnected) {
      const doc = await MongoModels.Booking.findOne({ bookingId }).lean();
      return stripMongoInternal(doc as unknown as Record<string, unknown>) as unknown as BookingRecord | null;
    }
    return readLocalStore().bookings.find((b) => b.bookingId === bookingId) ?? null;
  }

  async createBooking(record: BookingRecord): Promise<BookingRecord> {
    if (this.isMongoConnected) {
      await MongoModels.Booking.create(record);
      return record;
    }
    const store = readLocalStore();
    store.bookings.push(record);
    writeLocalStore(store);
    return record;
  }

  async updateBooking(bookingId: string, patch: Partial<BookingRecord>): Promise<BookingRecord | null> {
    if (this.isMongoConnected) {
      const doc = await MongoModels.Booking.findOneAndUpdate({ bookingId }, { $set: patch }, { new: true }).lean();
      return stripMongoInternal(doc as unknown as Record<string, unknown>) as unknown as BookingRecord | null;
    }
    const store = readLocalStore();
    const idx = store.bookings.findIndex((b) => b.bookingId === bookingId);
    if (idx === -1) return null;
    store.bookings[idx] = { ...store.bookings[idx], ...patch };
    writeLocalStore(store);
    return store.bookings[idx];
  }

  // ---- Payments & Payouts ----
  async listPayments(): Promise<PaymentTransactionRecord[]> {
    if (this.isMongoConnected) {
      const docs = await MongoModels.PaymentTransaction.find().sort({ timestamp: -1 }).lean();
      return stripMongoList(docs) as unknown as PaymentTransactionRecord[];
    }
    return [...readLocalStore().payments].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }

  async findPaymentById(transactionId: string): Promise<PaymentTransactionRecord | null> {
    if (this.isMongoConnected) {
      const doc = await MongoModels.PaymentTransaction.findOne({ transactionId }).lean();
      return stripMongoInternal(doc as unknown as Record<string, unknown>) as unknown as PaymentTransactionRecord | null;
    }
    return readLocalStore().payments.find((p) => p.transactionId === transactionId) ?? null;
  }

  async createPayment(record: PaymentTransactionRecord): Promise<PaymentTransactionRecord> {
    if (this.isMongoConnected) {
      await MongoModels.PaymentTransaction.create(record);
      return record;
    }
    const store = readLocalStore();
    store.payments.push(record);
    writeLocalStore(store);
    return record;
  }

  async updatePayment(transactionId: string, patch: Partial<PaymentTransactionRecord>): Promise<PaymentTransactionRecord | null> {
    if (this.isMongoConnected) {
      const doc = await MongoModels.PaymentTransaction.findOneAndUpdate({ transactionId }, { $set: patch }, { new: true }).lean();
      return stripMongoInternal(doc as unknown as Record<string, unknown>) as unknown as PaymentTransactionRecord | null;
    }
    const store = readLocalStore();
    const idx = store.payments.findIndex((p) => p.transactionId === transactionId);
    if (idx === -1) return null;
    store.payments[idx] = { ...store.payments[idx], ...patch };
    writeLocalStore(store);
    return store.payments[idx];
  }

  async listPayouts(): Promise<PartnerPayoutRecord[]> {
    if (this.isMongoConnected) {
      const docs = await MongoModels.PartnerPayout.find().sort({ createdAt: -1 }).lean();
      return stripMongoList(docs) as unknown as PartnerPayoutRecord[];
    }
    return [...readLocalStore().payouts].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async findPayoutById(payoutId: string): Promise<PartnerPayoutRecord | null> {
    if (this.isMongoConnected) {
      const doc = await MongoModels.PartnerPayout.findOne({ payoutId }).lean();
      return stripMongoInternal(doc as unknown as Record<string, unknown>) as unknown as PartnerPayoutRecord | null;
    }
    return readLocalStore().payouts.find((p) => p.payoutId === payoutId) ?? null;
  }

  async createPayout(record: PartnerPayoutRecord): Promise<PartnerPayoutRecord> {
    if (this.isMongoConnected) {
      await MongoModels.PartnerPayout.create(record);
      return record;
    }
    const store = readLocalStore();
    store.payouts.push(record);
    writeLocalStore(store);
    return record;
  }

  async updatePayout(payoutId: string, patch: Partial<PartnerPayoutRecord>): Promise<PartnerPayoutRecord | null> {
    if (this.isMongoConnected) {
      const doc = await MongoModels.PartnerPayout.findOneAndUpdate({ payoutId }, { $set: patch }, { new: true }).lean();
      return stripMongoInternal(doc as unknown as Record<string, unknown>) as unknown as PartnerPayoutRecord | null;
    }
    const store = readLocalStore();
    const idx = store.payouts.findIndex((p) => p.payoutId === payoutId);
    if (idx === -1) return null;
    store.payouts[idx] = { ...store.payouts[idx], ...patch };
    writeLocalStore(store);
    return store.payouts[idx];
  }

  // ---- Complaints ----
  async listComplaints(): Promise<ComplaintRecord[]> {
    if (this.isMongoConnected) {
      const docs = await MongoModels.Complaint.find().sort({ createdAt: -1 }).lean();
      return stripMongoList(docs) as unknown as ComplaintRecord[];
    }
    return [...readLocalStore().complaints].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async findComplaintById(complaintId: string): Promise<ComplaintRecord | null> {
    if (this.isMongoConnected) {
      const doc = await MongoModels.Complaint.findOne({ complaintId }).lean();
      return stripMongoInternal(doc as unknown as Record<string, unknown>) as unknown as ComplaintRecord | null;
    }
    return readLocalStore().complaints.find((c) => c.complaintId === complaintId) ?? null;
  }

  async createComplaint(record: ComplaintRecord): Promise<ComplaintRecord> {
    if (this.isMongoConnected) {
      await MongoModels.Complaint.create(record);
      return record;
    }
    const store = readLocalStore();
    store.complaints.push(record);
    writeLocalStore(store);
    return record;
  }

  async updateComplaint(complaintId: string, patch: Partial<ComplaintRecord>): Promise<ComplaintRecord | null> {
    if (this.isMongoConnected) {
      const doc = await MongoModels.Complaint.findOneAndUpdate({ complaintId }, { $set: patch }, { new: true }).lean();
      return stripMongoInternal(doc as unknown as Record<string, unknown>) as unknown as ComplaintRecord | null;
    }
    const store = readLocalStore();
    const idx = store.complaints.findIndex((c) => c.complaintId === complaintId);
    if (idx === -1) return null;
    store.complaints[idx] = { ...store.complaints[idx], ...patch };
    writeLocalStore(store);
    return store.complaints[idx];
  }

  // ---- Audit Logs ----
  async listAuditLogs(limit = 500): Promise<AuditLogRecord[]> {
    if (this.isMongoConnected) {
      const docs = await MongoModels.AuditLog.find().sort({ timestamp: -1 }).limit(limit).lean();
      return stripMongoList(docs) as unknown as AuditLogRecord[];
    }
    return [...readLocalStore().auditLogs].sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, limit);
  }

  async getLatestAuditHash(): Promise<string> {
    if (this.isMongoConnected) {
      const doc = await MongoModels.AuditLog.findOne().sort({ timestamp: -1 }).lean();
      return (doc as { immutableHash?: string } | null)?.immutableHash ?? 'GENESIS';
    }
    const logs = readLocalStore().auditLogs;
    if (logs.length === 0) return 'GENESIS';
    return logs[logs.length - 1].immutableHash;
  }

  async appendAuditLog(record: AuditLogRecord): Promise<void> {
    if (this.isMongoConnected) {
      await MongoModels.AuditLog.create(record);
      return;
    }
    const store = readLocalStore();
    store.auditLogs.push(record);
    writeLocalStore(store);
  }

  // ---- Notifications ----
  async listNotifications(limit = 50): Promise<NotificationRecord[]> {
    if (this.isMongoConnected) {
      const docs = await MongoModels.Notification.find().sort({ createdAt: -1 }).limit(limit).lean();
      return stripMongoList(docs) as unknown as NotificationRecord[];
    }
    return [...readLocalStore().notifications].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  }

  async createNotification(record: NotificationRecord): Promise<void> {
    if (this.isMongoConnected) {
      await MongoModels.Notification.create(record);
      return;
    }
    const store = readLocalStore();
    store.notifications.unshift(record);
    if (store.notifications.length > 200) store.notifications = store.notifications.slice(0, 200);
    writeLocalStore(store);
  }

  async markNotificationRead(notificationId: string, adminId: string): Promise<void> {
    if (this.isMongoConnected) {
      await MongoModels.Notification.updateOne(
        { notificationId },
        { $addToSet: { readByAdminIds: adminId } }
      );
      return;
    }
    const store = readLocalStore();
    const item = store.notifications.find((n) => n.notificationId === notificationId);
    if (item && !item.readByAdminIds.includes(adminId)) {
      item.readByAdminIds.push(adminId);
      writeLocalStore(store);
    }
  }
}

export const repo = new HomehelpRepository();
