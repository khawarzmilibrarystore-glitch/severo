import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db';
import { hasPermission, type AuthUserLike, type Permission, type UserRole } from '../src/lib/rbac';

export interface AuthenticatedUser extends AuthUserLike {
  accountId: string;
  accountCode: string;
  accountNameAr: string;
  accountNameEn: string;
  name: string;
  email: string;
  phone: string;
  jobId: string | null;
  jobCode: string;
  jobTitleAr: string;
  jobTitleEn: string;
  branchId: string | null;
  registerId: string | null;
  isProtectedOwner: boolean;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUser;
      authTokenHash?: string;
    }
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createSession(userId: string): { token: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const now = new Date();
  const expires = new Date(now.getTime() + 1000 * 60 * 60 * 24); // 24 hours
  db.prepare(`INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)`).run(
    tokenHash,
    userId,
    expires.toISOString(),
    now.toISOString(),
  );
  return { token, expiresAt: expires.toISOString() };
}

export function loadUserById(userId: string): AuthenticatedUser | null {
  const row = db
    .prepare(
      `SELECT u.*, a.code AS account_code, a.name_ar AS account_name_ar, a.name_en AS account_name_en, a.is_active AS account_active
       FROM users u
       JOIN accounts a ON a.id = u.account_id
       WHERE u.id = ?`,
    )
    .get(userId) as Record<string, unknown> | undefined;
  if (!row) return null;
  let permissions: string[] = [];
  try {
    permissions = JSON.parse(String(row.permissions_json || '[]'));
  } catch {
    permissions = [];
  }
  const role = String(row.role) as UserRole;
  const fallbackTitleAr =
    role === 'owner' ? 'مدير الحساب' : role === 'supervisor' ? 'مشرف فرع' : role === 'cashier' ? 'كاشير مبيعات' : 'عميل';
  const fallbackTitleEn =
    role === 'owner' ? 'Account Manager' : role === 'supervisor' ? 'Branch Supervisor' : role === 'cashier' ? 'POS Cashier' : 'Customer';

  return {
    id: String(row.id),
    accountId: String(row.account_id || 'acc-alkhwarizmi'),
    accountCode: String(row.account_code || 'ACC-KHW'),
    accountNameAr: String(row.account_name_ar || 'مكتبة الخوارزمي'),
    accountNameEn: String(row.account_name_en || 'Al-Khwarizmi Bookstore'),
    name: String(row.name),
    email: String(row.email),
    phone: String(row.phone || ''),
    role,
    jobId: row.job_id ? String(row.job_id) : null,
    jobCode: String(row.job_code || ''),
    jobTitleAr: String(row.job_title_ar || fallbackTitleAr),
    jobTitleEn: String(row.job_title_en || fallbackTitleEn),
    permissions,
    maxDiscountPercent: Number(row.max_discount_percent || 0),
    branchId: row.branch_id ? String(row.branch_id) : null,
    registerId: row.register_id ? String(row.register_id) : null,
    isActive: Number(row.is_active) === 1 && Number(row.account_active ?? 1) === 1,
    isProtectedOwner: Number(row.is_protected_owner) === 1,
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const rawToken = authHeader.slice(7).trim();
  if (!rawToken) {
    res.status(401).json({ error: 'Invalid session token' });
    return;
  }
  const tokenHash = hashToken(rawToken);
  const session = db
    .prepare(`SELECT user_id, expires_at FROM sessions WHERE token_hash = ?`)
    .get(tokenHash) as { user_id: string; expires_at: string } | undefined;

  if (!session) {
    res.status(401).json({ error: 'Session expired or invalid' });
    return;
  }
  if (new Date(session.expires_at).getTime() < Date.now()) {
    db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
    res.status(401).json({ error: 'Session expired' });
    return;
  }
  const user = loadUserById(session.user_id);
  if (!user || !user.isActive) {
    res.status(403).json({ error: 'Account inactive or not found' });
    return;
  }
  req.authUser = user;
  req.authTokenHash = tokenHash;
  next();
}

export function requirePermission(permission: Permission) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!hasPermission(req.authUser, permission)) {
      res.status(403).json({ error: `Permission denied: ${permission}` });
      return;
    }
    next();
  };
}

export function writeAuditLog(params: {
  accountId?: string;
  userId?: string | null;
  userName: string;
  action: string;
  entityType: string;
  entityId?: string;
  details?: Record<string, unknown>;
}): void {
  db.prepare(
    `INSERT INTO audit_logs (id, account_id, user_id, user_name, action, entity_type, entity_id, details_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    crypto.randomUUID(),
    params.accountId ?? 'acc-alkhwarizmi',
    params.userId ?? null,
    params.userName,
    params.action,
    params.entityType,
    params.entityId ?? '',
    JSON.stringify(params.details ?? {}),
    new Date().toISOString(),
  );
}
