import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { AdminRole } from './types.ts';

const EPHEMERAL_JWT_SECRET = crypto.randomBytes(32).toString('hex');
const EPHEMERAL_ENC_KEY = crypto.randomBytes(32);
const EPHEMERAL_WEBHOOK_SECRET = crypto.randomBytes(32).toString('hex');

function getJwtSecret(): string {
  return process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16
    ? process.env.JWT_SECRET.trim()
    : EPHEMERAL_JWT_SECRET;
}

function getEncryptionKey(): Buffer {
  const raw = process.env.FIELD_ENCRYPTION_KEY?.trim();
  if (!raw) return EPHEMERAL_ENC_KEY;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  return crypto.createHash('sha256').update(raw).digest();
}

export function getPaymentWebhookSecret(): string {
  return process.env.PAYMENT_WEBHOOK_SECRET?.trim() || EPHEMERAL_WEBHOOK_SECRET;
}

export function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) return reject(err);
      resolve(`${salt}:${derivedKey.toString('hex')}`);
    });
  });
}

export function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const parts = storedHash.split(':');
    if (parts.length !== 2) return resolve(false);
    const [salt, keyHex] = parts;
    const keyBuf = Buffer.from(keyHex, 'hex');
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) return reject(err);
      if (keyBuf.length !== derivedKey.length) return resolve(false);
      resolve(crypto.timingSafeEqual(keyBuf, derivedKey));
    });
  });
}

export interface AdminJwtPayload {
  adminId: string;
  email: string;
  name: string;
  role: AdminRole;
}

export function signAdminToken(payload: AdminJwtPayload): string {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: '12h', issuer: 'homehelp-admin' });
}

export function verifyAdminToken(token: string): AdminJwtPayload | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret(), { issuer: 'homehelp-admin' });
    if (typeof decoded === 'string') return null;
    return {
      adminId: String(decoded.adminId),
      email: String(decoded.email),
      name: String(decoded.name),
      role: decoded.role as AdminRole,
    };
  } catch {
    return null;
  }
}

export function encryptSensitiveField(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSensitiveField(ciphertext: string): string {
  const parts = ciphertext.split(':');
  if (parts.length !== 3) return '';
  const [ivHex, tagHex, dataHex] = parts;
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
  return decrypted.toString('utf8');
}

export function encryptBuffer(buf: Buffer): Buffer {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(buf), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]);
}

export function decryptBuffer(blob: Buffer): Buffer {
  if (blob.length < 28) throw new Error('Corrupted encrypted media payload');
  const key = getEncryptionKey();
  const iv = blob.subarray(0, 12);
  const tag = blob.subarray(12, 28);
  const data = blob.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

export function maskAadhaar(aadhaar: string): string {
  const digits = aadhaar.replace(/\D/g, '');
  if (digits.length < 4) return 'XXXX-XXXX-XXXX';
  return `XXXX-XXXX-${digits.slice(-4)}`;
}

export function maskPan(pan: string): string {
  const clean = pan.trim().toUpperCase();
  if (clean.length < 4) return 'XXXXX0000X';
  return `${clean.slice(0, 2)}XXX${clean.slice(5, 9)}${clean.slice(-1)}`;
}

export function maskBankAccount(account: string): string {
  const clean = account.replace(/\s+/g, '');
  if (clean.length <= 4) return 'XXXX';
  return `${'X'.repeat(clean.length - 4)}${clean.slice(-4)}`;
}

export function signMediaAccessUrl(fileId: string, adminId: string, ttlSeconds = 120): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const msg = `${fileId}:${adminId}:${exp}`;
  const sig = crypto.createHmac('sha256', getJwtSecret()).update(msg).digest('hex');
  return `/api/media/stream/${encodeURIComponent(fileId)}?exp=${exp}&uid=${encodeURIComponent(adminId)}&sig=${sig}`;
}

export function verifyMediaSignature(fileId: string, adminId: string, expStr: string, sig: string): boolean {
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const msg = `${fileId}:${adminId}:${exp}`;
  const expected = crypto.createHmac('sha256', getJwtSecret()).update(msg).digest('hex');
  const a = Buffer.from(sig, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export function computeRecordHash(payload: unknown, prevHash = 'GENESIS'): string {
  return crypto
    .createHash('sha256')
    .update(`${prevHash}:${JSON.stringify(payload)}`)
    .digest('hex');
}

export function verifyWebhookSignature(rawBody: string, providedSig: string): boolean {
  const expected = crypto
    .createHmac('sha256', getPaymentWebhookSecret())
    .update(rawBody)
    .digest('hex');
  const a = Buffer.from(providedSig, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export function sanitizeNoSqlInput<T>(input: T): T {
  if (Array.isArray(input)) {
    return input.map((item) => sanitizeNoSqlInput(item)) as unknown as T;
  }
  if (input !== null && typeof input === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      if (key.startsWith('$') || key.includes('.')) continue;
      clean[key] = sanitizeNoSqlInput(value);
    }
    return clean as T;
  }
  return input;
}

export const ROLE_PERMISSIONS: Record<AdminRole, string[]> = {
  [AdminRole.SUPER_ADMIN]: ['*'],
  [AdminRole.OPERATIONS_ADMIN]: [
    'dashboard:read',
    'partners:read',
    'partners:edit',
    'partners:suspend',
    'partners:notes',
    'location:read',
    'location:history',
    'bookings:read',
    'bookings:assign',
    'bookings:update',
    'customers:read',
    'customers:edit',
    'media:read',
    'services:read',
  ],
  [AdminRole.KYC_ADMIN]: [
    'dashboard:read',
    'partners:read',
    'partners:approve',
    'partners:notes',
    'kyc:read',
    'kyc:verify',
    'kyc:reveal_pii',
    'media:read',
    'media:verify',
  ],
  [AdminRole.FINANCE_ADMIN]: [
    'dashboard:read',
    'partners:read',
    'bookings:read',
    'customers:read',
    'payments:read',
    'payments:verify',
    'payments:refund',
    'payouts:read',
    'payouts:process',
    'payouts:adjust',
    'finance:export',
  ],
  [AdminRole.SUPPORT_ADMIN]: [
    'dashboard:read',
    'partners:read',
    'partners:notes',
    'customers:read',
    'bookings:read',
    'bookings:update',
    'complaints:read',
    'complaints:manage',
    'media:read',
    'services:read',
  ],
  [AdminRole.VIEWER]: [
    'dashboard:read',
    'partners:read',
    'location:read',
    'kyc:read',
    'media:read',
    'bookings:read',
    'services:read',
    'payments:read',
    'payouts:read',
    'customers:read',
    'complaints:read',
    'audit:read',
  ],
};

export function hasPermission(role: AdminRole, permission: string): boolean {
  const perms = ROLE_PERMISSIONS[role] || [];
  return perms.includes('*') || perms.includes(permission);
}
