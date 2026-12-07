import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { db, initSchema, UPLOADS_DIR, withTransaction } from './server/db';
import {
  createSession,
  hashPassword,
  loadUserById,
  requireAuth,
  requirePermission,
  verifyPassword,
  writeAuditLog,
} from './server/auth';
import { seedDefaultJobRolesForAccount, seedDemoTransactionsForOwner, seedInitialCatalogAndSettings } from './server/seed';
import {
  calculateCartTotals,
  calculateCoinsEarned,
  calculatePaymentsAndChange,
  calculateReturnItem,
  calculateShiftExpectedCash,
  DEFAULT_COINS_EARNED_PER_EGP,
  DEFAULT_COINS_PER_ONE_EGP,
  egpToCoinsRequired,
  roundEgp,
  type DiscountType,
} from './src/lib/posCalculations';
import {
  canApplyDiscountPercent,
  DEFAULT_ROLE_PERMISSIONS,
  hasPermission,
  normalizeJobCode,
  type UserRole,
} from './src/lib/rbac';
import { BRAND_THEME_PRESETS, DEFAULT_BRAND_THEME, sanitizeBrandTheme } from './src/lib/brandTheme';

dotenv.config();

initSchema();
seedInitialCatalogAndSettings();

const app = express();
app.use(express.json({ limit: '6mb' }));

// Safe confined static serving for uploaded brand/product images
app.get('/uploads/:accountId/:filename', (req, res) => {
  const accountId = String(req.params.accountId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const filename = String(req.params.filename || '').replace(/[^a-zA-Z0-9._-]/g, '');
  if (!accountId || !filename) {
    res.status(404).end();
    return;
  }
  const baseDir = path.resolve(UPLOADS_DIR, accountId);
  const resolved = path.resolve(baseDir, filename);
  if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).end();
    return;
  }
  res.sendFile(resolved);
});

function getDefaultBranchAndRegister(accountId: string): { branchId: string; warehouseId: string; registerId: string } {
  const br = db.prepare(`SELECT id FROM branches WHERE account_id = ? ORDER BY created_at ASC LIMIT 1`).get(accountId) as
    | { id: string }
    | undefined;
  const wh = db
    .prepare(`SELECT id FROM warehouses WHERE account_id = ? ORDER BY is_default DESC LIMIT 1`)
    .get(accountId) as { id: string } | undefined;
  const reg = db.prepare(`SELECT id FROM registers WHERE account_id = ? ORDER BY id ASC LIMIT 1`).get(accountId) as
    | { id: string }
    | undefined;
  return {
    branchId: br?.id || 'br-main',
    warehouseId: wh?.id || 'wh-main',
    registerId: reg?.id || 'reg-1',
  };
}

function getSetting<T>(key: string, fallback: T, accountId = 'acc-alkhwarizmi'): T {
  const row = db
    .prepare(`SELECT value_json FROM settings WHERE account_id = ? AND key = ?`)
    .get(accountId, key) as { value_json: string } | undefined;
  if (!row) return fallback;
  try {
    return JSON.parse(row.value_json) as T;
  } catch {
    return fallback;
  }
}

const ALLOWED_PAYMENT_METHODS = ['cash', 'card', 'wallet', 'instapay', 'coins', 'credit'] as const;

function normalizePaymentMethod(raw: unknown): string {
  const val = String(raw || 'cash').trim().toLowerCase();
  return (ALLOWED_PAYMENT_METHODS as readonly string[]).includes(val) ? val : 'cash';
}

function sanitizeImageUrl(raw: unknown): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (val.startsWith('/uploads/') || val.startsWith('/src/assets/')) return val;
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return val;
  } catch {
    return '';
  }
  return '';
}

function getEffectiveBusinessSettings(accountId = 'acc-alkhwarizmi') {
  const raw = getSetting<Record<string, unknown>>('business', {}, accountId);
  const account = db.prepare(`SELECT name_ar, name_en FROM accounts WHERE id = ?`).get(accountId) as
    | { name_ar: string; name_en: string }
    | undefined;
  const coinsEarnedPerEgp =
    raw.coinsEarnedPerEgp !== undefined && Number.isFinite(Number(raw.coinsEarnedPerEgp))
      ? Math.max(0, Number(raw.coinsEarnedPerEgp))
      : DEFAULT_COINS_EARNED_PER_EGP;
  const coinsPerOneEgp =
    raw.coinsPerOneEgp !== undefined && Number.isFinite(Number(raw.coinsPerOneEgp))
      ? Math.max(1, Number(raw.coinsPerOneEgp))
      : DEFAULT_COINS_PER_ONE_EGP;
  return {
    nameAr: account?.name_ar || 'Severo Store',
    nameEn: account?.name_en || 'Severo Store',
    branchAddress: '',
    phone: '',
    taxRegistrationNumber: '',
    currency: 'EGP',
    timezone: 'Africa/Cairo',
    dateFormat: 'dd/MM/yyyy',
    defaultTaxRate: 0,
    taxInclusive: true,
    ...raw,
    loyaltyPointsPerEgp: coinsEarnedPerEgp,
    coinsEarnedPerEgp,
    coinsPerOneEgp,
  };
}

function getEffectivePaymentMethods(accountId = 'acc-alkhwarizmi') {
  const methods = getSetting<Array<{ id: string; nameAr: string; nameEn: string; enabled: boolean }>>(
    'paymentMethods',
    [],
    accountId,
  );
  if (!methods.some((m) => m.id === 'coins')) {
    const coinsEntry = { id: 'coins', nameAr: 'الكازيونات (كوينز)', nameEn: 'Kazionat Coins', enabled: true };
    const creditIdx = methods.findIndex((m) => m.id === 'credit');
    if (creditIdx >= 0) {
      return [...methods.slice(0, creditIdx), coinsEntry, ...methods.slice(creditIdx)];
    }
    return [...methods, coinsEntry];
  }
  return methods;
}

function getAccountPublicRecord(accountId: string) {
  const row = db.prepare(`SELECT * FROM accounts WHERE id = ?`).get(accountId) as Record<string, unknown> | undefined;
  if (!row) return null;
  let theme = DEFAULT_BRAND_THEME;
  try {
    theme = sanitizeBrandTheme(JSON.parse(String(row.theme_json || '{}')));
  } catch {
    theme = DEFAULT_BRAND_THEME;
  }
  const ownerExists = db
    .prepare(`SELECT id FROM users WHERE account_id = ? AND role = 'owner' LIMIT 1`)
    .get(accountId);
  return {
    id: String(row.id),
    code: String(row.code),
    nameAr: String(row.name_ar),
    nameEn: String(row.name_en),
    industry: String(row.industry || 'retail'),
    taglineAr: String(row.tagline_ar || ''),
    taglineEn: String(row.tagline_en || ''),
    logoUrl: String(row.logo_url || ''),
    theme,
    isActive: Number(row.is_active) === 1,
    isDemo: Number(row.is_demo) === 1,
    needsOwnerSetup: !ownerExists,
  };
}

function generateUniqueCustomerCode(accountId: string, requestedCode?: string): string {
  const prefix = accountId === 'acc-drphone' ? 'DRP' : accountId === 'acc-mas' ? 'MAS' : accountId === 'acc-alkhwarizmi' ? 'AK' : 'SV';
  const raw = String(requestedCode || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (raw) {
    const candidate = raw.includes('-') ? raw : `${prefix}-C-${raw}`;
    const existing = db
      .prepare(`SELECT id FROM customers WHERE account_id = ? AND lower(code) = lower(?)`)
      .get(accountId, candidate);
    if (!existing) return candidate;
  }
  const countRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM customers WHERE account_id = ?`)
    .get(accountId) as { cnt: number };
  let seq = 1001 + Number(countRow.cnt || 0);
  for (let i = 0; i < 100; i++) {
    const candidate = `${prefix}-C-${seq + i}`;
    const existing = db
      .prepare(`SELECT id FROM customers WHERE account_id = ? AND lower(code) = lower(?)`)
      .get(accountId, candidate);
    if (!existing) return candidate;
  }
  return `${prefix}-C-${Math.floor(10000 + Math.random() * 90000)}`;
}

function getDateWindow(range: string, fromDate?: string, toDate?: string): { startIso: string; endIso: string } {
  const now = new Date();
  const end = toDate ? new Date(`${toDate}T23:59:59.999Z`) : new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  let start: Date;

  switch (range) {
    case 'yesterday': {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      start = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 0, 0, 0, 0);
      const yEnd = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 23, 59, 59, 999);
      return { startIso: start.toISOString(), endIso: yEnd.toISOString() };
    }
    case 'week': {
      start = new Date(now);
      start.setDate(start.getDate() - 6);
      start.setHours(0, 0, 0, 0);
      break;
    }
    case 'month': {
      start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      break;
    }
    case 'year': {
      start = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      break;
    }
    case 'custom': {
      start = fromDate ? new Date(`${fromDate}T00:00:00.000Z`) : new Date(now.getFullYear(), now.getMonth(), 1);
      break;
    }
    case 'today':
    default: {
      start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      break;
    }
  }
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

// ---------------------------------------------------------------------------
// SEVERO MULTI-TENANT ACCOUNTS, AUTH & JOB-ID LOGIN ROUTES
// ---------------------------------------------------------------------------

app.get('/api/accounts/directory', (_req, res) => {
  const rows = db.prepare(`SELECT id FROM accounts WHERE is_active = 1 ORDER BY created_at ASC`).all() as Array<{ id: string }>;
  const accounts = rows.map((r) => getAccountPublicRecord(r.id)).filter(Boolean);
  res.json({ accounts });
});

app.post('/api/accounts/register-business', (req, res) => {
  const b = req.body || {};
  const nameAr = String(b.nameAr || b.nameEn || '').trim();
  const nameEn = String(b.nameEn || b.nameAr || '').trim();
  const rawCode = String(b.accountCode || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  const accountCode = rawCode ? (rawCode.startsWith('ACC-') ? rawCode : `ACC-${rawCode}`).slice(0, 20) : `ACC-${Math.floor(100 + Math.random() * 900)}`;
  const industry = String(b.industry || 'Retail Store').trim();
  const managerName = String(b.managerName || '').trim();
  const managerEmail = String(b.managerEmail || '').trim().toLowerCase();
  const managerPassword = String(b.managerPassword || '');
  const theme = sanitizeBrandTheme(b.theme || BRAND_THEME_PRESETS[0].theme);

  if (!nameEn || !managerName || !managerEmail || !managerEmail.includes('@') || managerPassword.length < 6) {
    res.status(400).json({ error: 'Business name, Account Manager name, valid email, and password (6+ chars) are required' });
    return;
  }

  const dupAcc = db.prepare(`SELECT id FROM accounts WHERE lower(code) = lower(?)`).get(accountCode);
  if (dupAcc) {
    res.status(409).json({ error: `Account code "${accountCode}" already exists` });
    return;
  }
  const dupEmail = db.prepare(`SELECT id FROM users WHERE lower(email) = ?`).get(managerEmail);
  if (dupEmail) {
    res.status(409).json({ error: 'Manager email is already registered' });
    return;
  }

  const accountId = `acc-${crypto.randomUUID().slice(0, 8)}`;
  const branchId = `br-${accountId.slice(4, 10)}`;
  const warehouseId = `wh-${accountId.slice(4, 10)}`;
  const registerId = `reg-${accountId.slice(4, 10)}`;
  const ownerId = `usr-mgr-${crypto.randomUUID().slice(0, 8)}`;
  const prefix = accountCode.replace(/^ACC-/, '').slice(0, 5) || 'BIZ';
  const jobCode = `JOB-${prefix}-MGR`;
  const now = new Date().toISOString();

  withTransaction(() => {
    db.prepare(
      `INSERT INTO accounts (id, code, name_ar, name_en, industry, tagline_ar, tagline_en, logo_url, theme_json, is_active, is_demo, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, 1, 0, ?)`,
    ).run(
      accountId,
      accountCode,
      nameAr || nameEn,
      nameEn,
      industry,
      `حساب ${nameAr || nameEn} على منصة Severo`,
      `${nameEn} Workspace on Severo`,
      JSON.stringify(theme),
      now,
    );

    db.prepare(
      `INSERT INTO branches (id, account_id, name_ar, name_en, address, phone, is_active, created_at)
       VALUES (?, ?, ?, ?, '', '', 1, ?)`,
    ).run(branchId, accountId, `${nameAr || nameEn} — الفرع الرئيسي`, `${nameEn} — Main Branch`, now);

    db.prepare(
      `INSERT INTO warehouses (id, account_id, branch_id, name_ar, name_en, is_default)
       VALUES (?, ?, ?, 'المخزن الرئيسي', 'Main Warehouse', 1)`,
    ).run(warehouseId, accountId, branchId);

    db.prepare(
      `INSERT INTO registers (id, account_id, branch_id, name_ar, name_en, is_active)
       VALUES (?, ?, ?, 'كاشير 1', 'Register 1', 1)`,
    ).run(registerId, accountId, branchId);

    db.prepare(
      `INSERT INTO categories (id, account_id, name_ar, name_en, parent_id, sort_order)
       VALUES (?, ?, 'عام', 'General', NULL, 1)`,
    ).run(`cat-${accountId.slice(4, 10)}-gen`, accountId);

    seedDefaultJobRolesForAccount(accountId, prefix);
    const mgrJobId = `job-${accountId}-mgr`;

    db.prepare(
      `INSERT INTO users (id, account_id, name, email, phone, password_hash, role, job_id, job_code, job_title_ar, job_title_en, permissions_json, max_discount_percent, branch_id, register_id, is_active, is_protected_owner, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'owner', ?, ?, 'مدير الحساب', 'Account Manager', ?, 100, ?, ?, 1, 1, ?)`,
    ).run(
      ownerId,
      accountId,
      managerName,
      managerEmail,
      String(b.managerPhone || ''),
      hashPassword(managerPassword),
      mgrJobId,
      jobCode,
      JSON.stringify(DEFAULT_ROLE_PERMISSIONS.owner),
      branchId,
      registerId,
      now,
    );

    // Seed default settings for this account
    const defaultSettings: Record<string, unknown> = {
      business: {
        nameAr: nameAr || nameEn,
        nameEn,
        branchAddress: String(b.branchAddress || ''),
        phone: String(b.managerPhone || ''),
        taxRegistrationNumber: '',
        currency: 'EGP',
        timezone: 'Africa/Cairo',
        dateFormat: 'dd/MM/yyyy',
        defaultTaxRate: 0,
        taxInclusive: true,
        loyaltyPointsPerEgp: 50,
        coinsEarnedPerEgp: 50,
        coinsPerOneEgp: 1000,
      },
      stockPolicy: { allowNegativeStock: false, reserveHeldStock: false, lowStockAlertEnabled: true },
      scanner: { enabled: true, suffixKey: 'Enter', stripPrefix: '', scanTimeoutMs: 180, duplicateBehavior: 'increment', playSoundOnScan: true },
      receipt: {
        defaultPaperSize: '80mm',
        showLogo: true,
        showQr: true,
        isLegalTaxInvoice: false,
        returnPolicyAr: 'الاستبدال والاسترجاع خلال 14 يوماً بأصل الفاتورة.',
        returnPolicyEn: 'Returns and exchanges within 14 days with original receipt.',
      },
      paymentMethods: [
        { id: 'cash', nameAr: 'نقدي (كاش)', nameEn: 'Cash', enabled: true },
        { id: 'card', nameAr: 'بطاقة بنكية', nameEn: 'Bank Card', enabled: true },
        { id: 'wallet', nameAr: 'محفظة إلكترونية', nameEn: 'Mobile Wallet', enabled: true },
        { id: 'instapay', nameAr: 'إنستاباي / تحويل', nameEn: 'InstaPay / Transfer', enabled: true },
        { id: 'coins', nameAr: 'الكازيونات (كوينز)', nameEn: 'Kazionat Coins', enabled: true },
        { id: 'credit', nameAr: 'آجل على حساب العميل', nameEn: 'Customer Credit', enabled: true },
      ],
    };
    const setStmt = db.prepare(`INSERT INTO settings (account_id, key, value_json, updated_at) VALUES (?, ?, ?, ?)`);
    for (const [k, v] of Object.entries(defaultSettings)) {
      setStmt.run(accountId, k, JSON.stringify(v), now);
    }

    writeAuditLog({
      accountId,
      userId: ownerId,
      userName: managerName,
      action: 'account.register_business',
      entityType: 'account',
      entityId: accountId,
      details: { accountCode, nameEn, jobCode },
    });
  });

  const user = loadUserById(ownerId)!;
  const session = createSession(ownerId);
  res.status(201).json({ token: session.token, expiresAt: session.expiresAt, user, account: getAccountPublicRecord(accountId) });
});

app.get('/api/auth/bootstrap-status', (req, res) => {
  const accountId = String(req.query.accountId || 'acc-alkhwarizmi').trim();
  const ownerRow = db
    .prepare(`SELECT id, name, email FROM users WHERE account_id = ? AND role = 'owner' LIMIT 1`)
    .get(accountId) as { id: string; name: string; email: string } | undefined;
  res.json({
    accountId,
    needsOwnerSetup: !ownerRow,
    envPasscodeConfigured: Boolean(process.env.OWNER_INITIAL_PASSCODE && process.env.OWNER_INITIAL_PASSCODE.trim()),
  });
});

app.post('/api/auth/bootstrap-owner', (req, res) => {
  const accountId = String(req.body?.accountId || 'acc-alkhwarizmi').trim();
  const acc = db.prepare(`SELECT * FROM accounts WHERE id = ?`).get(accountId) as Record<string, unknown> | undefined;
  if (!acc) {
    res.status(404).json({ error: 'Business account not found' });
    return;
  }

  const existingOwner = db
    .prepare(`SELECT id FROM users WHERE account_id = ? AND role = 'owner' LIMIT 1`)
    .get(accountId);
  if (existingOwner) {
    res.status(409).json({ error: 'Account Manager already initialized for this account' });
    return;
  }

  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const seedDemoStaff = Boolean(req.body?.seedDemoStaff);
  const staffPassword = String(req.body?.staffPassword || password);

  if (!name || !email || !email.includes('@')) {
    res.status(400).json({ error: 'Valid Account Manager name and email are required' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters' });
    return;
  }
  if (seedDemoStaff && staffPassword.length < 6) {
    res.status(400).json({ error: 'Staff password must be at least 6 characters' });
    return;
  }

  const dupEmail = db.prepare(`SELECT id FROM users WHERE lower(email) = ?`).get(email);
  if (dupEmail) {
    res.status(409).json({ error: 'Email already registered' });
    return;
  }

  const ownerId = `usr-owner-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  const defaults = getDefaultBranchAndRegister(accountId);
  const prefix =
    accountId === 'acc-drphone'
      ? 'DRP'
      : accountId === 'acc-mas'
        ? 'MAS'
        : accountId === 'acc-alkhwarizmi'
          ? 'KHW'
          : String(acc.code || 'BIZ').replace(/^ACC-/, '').slice(0, 5) || 'BIZ';
  const mgrJobCode = `JOB-${prefix}-MGR`;
  const mgrJobId = `job-${accountId}-mgr`;

  withTransaction(() => {
    db.prepare(
      `INSERT INTO users (id, account_id, name, email, phone, password_hash, role, job_id, job_code, job_title_ar, job_title_en, permissions_json, max_discount_percent, branch_id, register_id, is_active, is_protected_owner, created_at)
       VALUES (?, ?, ?, ?, '', ?, 'owner', ?, ?, 'مدير الحساب', 'Account Manager', ?, 100, ?, ?, 1, 1, ?)`,
    ).run(
      ownerId,
      accountId,
      name,
      email,
      hashPassword(password),
      mgrJobId,
      mgrJobCode,
      JSON.stringify(DEFAULT_ROLE_PERMISSIONS.owner),
      defaults.branchId,
      defaults.registerId,
      now,
    );

    if (seedDemoStaff && accountId === 'acc-alkhwarizmi') {
      db.prepare(
        `INSERT OR IGNORE INTO users (id, account_id, name, email, phone, password_hash, role, job_id, job_code, job_title_ar, job_title_en, permissions_json, max_discount_percent, branch_id, register_id, is_active, is_protected_owner, created_at)
         VALUES ('usr-sup-demo', 'acc-alkhwarizmi', 'أحمد الشافعي (مشرف)', 'supervisor@alkhwarizmi.local', '01000000002', ?, 'supervisor', 'job-acc-alkhwarizmi-sup', 'JOB-KHW-SUP', 'مشرف فرع ومخزون', 'Branch Supervisor', ?, 25, 'br-main', 'reg-1', 1, 0, ?)`,
      ).run(hashPassword(staffPassword), JSON.stringify(DEFAULT_ROLE_PERMISSIONS.supervisor), now);

      db.prepare(
        `INSERT OR IGNORE INTO users (id, account_id, name, email, phone, password_hash, role, job_id, job_code, job_title_ar, job_title_en, permissions_json, max_discount_percent, branch_id, register_id, is_active, is_protected_owner, created_at)
         VALUES ('usr-cashier-demo', 'acc-alkhwarizmi', 'ندى محمود (كاشير)', 'cashier@alkhwarizmi.local', '01000000003', ?, 'cashier', 'job-acc-alkhwarizmi-csh', 'JOB-KHW-CSH', 'كاشير مبيعات', 'POS Cashier', ?, 10, 'br-main', 'reg-1', 1, 0, ?)`,
      ).run(hashPassword(staffPassword), JSON.stringify(DEFAULT_ROLE_PERMISSIONS.cashier), now);

      db.prepare(
        `INSERT OR IGNORE INTO users (id, account_id, name, email, phone, password_hash, role, job_id, job_code, job_title_ar, job_title_en, permissions_json, max_discount_percent, branch_id, register_id, is_active, is_protected_owner, created_at)
         VALUES ('usr-cust-demo', 'acc-alkhwarizmi', 'مريم حسام الدين (عميل)', 'customer@alkhwarizmi.local', '01012345678', ?, 'customer', NULL, '', 'عميل', 'Customer', '[]', 0, NULL, NULL, 1, 0, ?)`,
      ).run(hashPassword(staffPassword), now);

      db.prepare(`UPDATE customers SET user_id = 'usr-cust-demo' WHERE id = 'cust-1' AND user_id IS NULL`).run();

      // Also initialize Dr. Phone demo staff with the same user-chosen setup password if none exist yet
      const drpOwnerExists = db
        .prepare(`SELECT id FROM users WHERE account_id = 'acc-drphone' AND role = 'owner' LIMIT 1`)
        .get();
      if (!drpOwnerExists) {
        const drpOwnerId = 'usr-drp-mgr-demo';
        db.prepare(
          `INSERT OR IGNORE INTO users (id, account_id, name, email, phone, password_hash, role, job_id, job_code, job_title_ar, job_title_en, permissions_json, max_discount_percent, branch_id, register_id, is_active, is_protected_owner, created_at)
           VALUES (?, 'acc-drphone', 'إدارة دكتور فون', 'drphone@severo.local', '01055550001', ?, 'owner', 'job-acc-drphone-mgr', 'JOB-DRP-MGR', 'مدير حساب دكتور فون', 'Dr. Phone Account Manager', ?, 100, 'br-drp-main', 'reg-drp-1', 1, 1, ?)`,
        ).run(drpOwnerId, hashPassword(staffPassword), JSON.stringify(DEFAULT_ROLE_PERMISSIONS.owner), now);

        db.prepare(
          `INSERT OR IGNORE INTO users (id, account_id, name, email, phone, password_hash, role, job_id, job_code, job_title_ar, job_title_en, permissions_json, max_discount_percent, branch_id, register_id, is_active, is_protected_owner, created_at)
           VALUES ('usr-drp-csh-demo', 'acc-drphone', 'كريم طارق (كاشير دكتور فون)', 'cashier@drphone.local', '01055550003', ?, 'cashier', 'job-acc-drphone-csh', 'JOB-DRP-CSH', 'كاشير مبيعات وصيانة', 'Dr. Phone POS Cashier', ?, 10, 'br-drp-main', 'reg-drp-1', 1, 0, ?)`,
        ).run(hashPassword(staffPassword), JSON.stringify(DEFAULT_ROLE_PERMISSIONS.cashier), now);

        seedDemoTransactionsForOwner(drpOwnerId, 'acc-drphone');
      }
    } else if (seedDemoStaff && accountId === 'acc-drphone') {
      db.prepare(
        `INSERT OR IGNORE INTO users (id, account_id, name, email, phone, password_hash, role, job_id, job_code, job_title_ar, job_title_en, permissions_json, max_discount_percent, branch_id, register_id, is_active, is_protected_owner, created_at)
         VALUES ('usr-drp-sup-demo', 'acc-drphone', 'مهندس صيانة ومشرف', 'supervisor@drphone.local', '01055550002', ?, 'supervisor', 'job-acc-drphone-sup', 'JOB-DRP-SUP', 'مشرف فرع وصيانة', 'Branch Supervisor', ?, 25, 'br-drp-main', 'reg-drp-1', 1, 0, ?)`,
      ).run(hashPassword(staffPassword), JSON.stringify(DEFAULT_ROLE_PERMISSIONS.supervisor), now);

      db.prepare(
        `INSERT OR IGNORE INTO users (id, account_id, name, email, phone, password_hash, role, job_id, job_code, job_title_ar, job_title_en, permissions_json, max_discount_percent, branch_id, register_id, is_active, is_protected_owner, created_at)
         VALUES ('usr-drp-csh-demo', 'acc-drphone', 'كاشير دكتور فون', 'cashier@drphone.local', '01055550003', ?, 'cashier', 'job-acc-drphone-csh', 'JOB-DRP-CSH', 'كاشير مبيعات', 'POS Cashier', ?, 10, 'br-drp-main', 'reg-drp-1', 1, 0, ?)`,
      ).run(hashPassword(staffPassword), JSON.stringify(DEFAULT_ROLE_PERMISSIONS.cashier), now);
    } else if (seedDemoStaff && accountId === 'acc-mas') {
      db.prepare(
        `INSERT OR IGNORE INTO users (id, account_id, name, email, phone, password_hash, role, job_id, job_code, job_title_ar, job_title_en, permissions_json, max_discount_percent, branch_id, register_id, is_active, is_protected_owner, created_at)
         VALUES ('usr-mas-sup-demo', 'acc-mas', 'مشرف فرع مكتبة ماس', 'supervisor@mas.local', '01077770002', ?, 'supervisor', 'job-acc-mas-sup', 'JOB-MAS-SUP', 'مشرف فرع ومخزون', 'Branch Supervisor', ?, 25, 'br-mas-main', 'reg-mas-1', 1, 0, ?)`,
      ).run(hashPassword(staffPassword), JSON.stringify(DEFAULT_ROLE_PERMISSIONS.supervisor), now);

      db.prepare(
        `INSERT OR IGNORE INTO users (id, account_id, name, email, phone, password_hash, role, job_id, job_code, job_title_ar, job_title_en, permissions_json, max_discount_percent, branch_id, register_id, is_active, is_protected_owner, created_at)
         VALUES ('usr-mas-csh-demo', 'acc-mas', 'كاشير مكتبة ماس', 'cashier@mas.local', '01077770003', ?, 'cashier', 'job-acc-mas-csh', 'JOB-MAS-CSH', 'كاشير مبيعات', 'POS Cashier', ?, 10, 'br-mas-main', 'reg-mas-1', 1, 0, ?)`,
      ).run(hashPassword(staffPassword), JSON.stringify(DEFAULT_ROLE_PERMISSIONS.cashier), now);

      db.prepare(
        `INSERT OR IGNORE INTO users (id, account_id, name, email, phone, password_hash, role, job_id, job_code, job_title_ar, job_title_en, permissions_json, max_discount_percent, branch_id, register_id, is_active, is_protected_owner, created_at)
         VALUES ('usr-mas-cust-demo', 'acc-mas', 'سارة محمود الألفي (عميل)', 'customer@mas.local', '01099887766', ?, 'customer', NULL, '', 'عميل', 'Customer', '[]', 0, NULL, NULL, 1, 0, ?)`,
      ).run(hashPassword(staffPassword), now);

      db.prepare(`UPDATE customers SET user_id = 'usr-mas-cust-demo' WHERE id = 'cust-mas-1' AND user_id IS NULL`).run();
    }

    seedDemoTransactionsForOwner(ownerId, accountId);
    writeAuditLog({
      accountId,
      userId: ownerId,
      userName: name,
      action: 'owner.bootstrap',
      entityType: 'user',
      entityId: ownerId,
      details: { email, jobCode: mgrJobCode, seedDemoStaff },
    });
  });

  const user = loadUserById(ownerId)!;
  const session = createSession(ownerId);
  res.status(201).json({
    token: session.token,
    expiresAt: session.expiresAt,
    user,
    account: getAccountPublicRecord(accountId),
  });
});

app.post('/api/auth/login', (req, res) => {
  const b = req.body || {};
  const password = String(b.password || '');
  const accountIdFilter = b.accountId ? String(b.accountId).trim() : '';
  const accountCodeFilter = b.accountCode ? String(b.accountCode).trim().toUpperCase() : '';
  const jobCodeRaw = b.jobCode ? normalizeJobCode(String(b.jobCode)) : '';
  const identifier = String(b.email || '').trim().toLowerCase();

  if ((!identifier && !jobCodeRaw) || !password) {
    res.status(400).json({ error: 'Account credentials (email/phone or Job ID) and password are required' });
    return;
  }

  let resolvedAccountId = accountIdFilter;
  if (!resolvedAccountId && accountCodeFilter) {
    const acc = db
      .prepare(`SELECT id FROM accounts WHERE upper(code) = ?`)
      .get(accountCodeFilter) as { id: string } | undefined;
    if (!acc) {
      res.status(401).json({ error: 'Business account code not found' });
      return;
    }
    resolvedAccountId = acc.id;
  }

  let row: Record<string, unknown> | undefined;
  if (jobCodeRaw) {
    row = resolvedAccountId
      ? (db
          .prepare(`SELECT * FROM users WHERE account_id = ? AND upper(job_code) = ? LIMIT 1`)
          .get(resolvedAccountId, jobCodeRaw) as Record<string, unknown> | undefined)
      : (db
          .prepare(`SELECT * FROM users WHERE upper(job_code) = ? LIMIT 1`)
          .get(jobCodeRaw) as Record<string, unknown> | undefined);
  } else {
    row = resolvedAccountId
      ? (db
          .prepare(`SELECT * FROM users WHERE account_id = ? AND (lower(email) = ? OR phone = ? OR upper(job_code) = upper(?)) LIMIT 1`)
          .get(resolvedAccountId, identifier, identifier, identifier) as Record<string, unknown> | undefined)
      : (db
          .prepare(`SELECT * FROM users WHERE lower(email) = ? OR phone = ? OR upper(job_code) = upper(?) LIMIT 1`)
          .get(identifier, identifier, identifier) as Record<string, unknown> | undefined);
  }

  if (!row) {
    res.status(401).json({ error: 'Invalid credentials or Job ID' });
    return;
  }

  const envPasscode = process.env.OWNER_INITIAL_PASSCODE?.trim();
  const isOwnerWithEnvOverride = String(row.role) === 'owner' && envPasscode && password === envPasscode;

  if (!isOwnerWithEnvOverride && !verifyPassword(password, String(row.password_hash))) {
    res.status(401).json({ error: 'Invalid credentials' });
    return;
  }

  if (Number(row.is_active) !== 1) {
    res.status(403).json({ error: 'Account is deactivated' });
    return;
  }

  const user = loadUserById(String(row.id))!;
  const session = createSession(user.id);
  writeAuditLog({
    accountId: user.accountId,
    userId: user.id,
    userName: user.name,
    action: jobCodeRaw ? 'auth.login_job' : 'auth.login',
    entityType: 'user',
    entityId: user.id,
    details: { jobCode: user.jobCode },
  });

  res.json({
    token: session.token,
    expiresAt: session.expiresAt,
    user,
    account: getAccountPublicRecord(user.accountId),
  });
});

app.post('/api/auth/register-customer', (req, res) => {
  const fullName = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const phone = String(req.body?.phone || '').trim();
  const password = String(req.body?.password || '');
  const accountId = String(req.body?.accountId || 'acc-alkhwarizmi').trim();

  if (!fullName || !email || !email.includes('@') || !phone || password.length < 6) {
    res.status(400).json({ error: 'Valid name, email, phone, and password (min 6 chars) are required' });
    return;
  }

  const acc = db.prepare(`SELECT id FROM accounts WHERE id = ?`).get(accountId);
  if (!acc) {
    res.status(404).json({ error: 'Business account not found' });
    return;
  }

  const dup = db.prepare(`SELECT id FROM users WHERE lower(email) = ?`).get(email);
  if (dup) {
    res.status(409).json({ error: 'Email is already registered' });
    return;
  }

  const userId = `usr-c-${crypto.randomUUID().slice(0, 8)}`;
  const customerId = `cust-${crypto.randomUUID().slice(0, 8)}`;
  const code = generateUniqueCustomerCode(accountId);
  const now = new Date().toISOString();

  withTransaction(() => {
    db.prepare(
      `INSERT INTO users (id, account_id, name, email, phone, password_hash, role, job_id, job_code, job_title_ar, job_title_en, permissions_json, max_discount_percent, is_active, is_protected_owner, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'customer', NULL, '', 'عميل', 'Customer', '[]', 0, 1, 0, ?)`,
    ).run(userId, accountId, fullName, email, phone, hashPassword(password), now);

    db.prepare(
      `INSERT INTO customers (id, account_id, code, full_name, phone, email, address, customer_group, preferred_payment_method, discount_percent, loyalty_points, account_balance, credit_limit, notes, user_id, is_demo, created_at)
       VALUES (?, ?, ?, ?, ?, ?, '', 'retail', 'cash', 0, 500, 0, 0, 'تسجيل ذاتي من بوابة العملاء', ?, 0, ?)`,
    ).run(customerId, accountId, code, fullName, phone, email, userId, now);
  });

  const user = loadUserById(userId)!;
  const session = createSession(userId);
  res.status(201).json({ token: session.token, expiresAt: session.expiresAt, user, account: getAccountPublicRecord(accountId) });
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
  if (req.authTokenHash) {
    db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(req.authTokenHash);
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.authUser, account: getAccountPublicRecord(req.authUser!.accountId) });
});

app.get('/api/account/current', requireAuth, (req, res) => {
  res.json({ account: getAccountPublicRecord(req.authUser!.accountId) });
});

app.put('/api/account/branding', requireAuth, requirePermission('branding.manage'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const existing = db.prepare(`SELECT * FROM accounts WHERE id = ?`).get(accountId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Account not found' });
    return;
  }
  const b = req.body || {};
  const nextTheme = sanitizeBrandTheme(b.theme || JSON.parse(String(existing.theme_json || '{}')));
  const nextNameAr = String(b.nameAr ?? existing.name_ar).trim() || String(existing.name_ar);
  const nextNameEn = String(b.nameEn ?? existing.name_en).trim() || String(existing.name_en);
  const nextIndustry = String(b.industry ?? existing.industry).trim();
  const nextTagAr = String(b.taglineAr ?? existing.tagline_ar).trim();
  const nextTagEn = String(b.taglineEn ?? existing.tagline_en).trim();
  const nextLogoUrl = b.logoUrl !== undefined ? sanitizeImageUrl(b.logoUrl) : String(existing.logo_url || '');

  db.prepare(
    `UPDATE accounts SET name_ar = ?, name_en = ?, industry = ?, tagline_ar = ?, tagline_en = ?, logo_url = ?, theme_json = ? WHERE id = ?`,
  ).run(nextNameAr, nextNameEn, nextIndustry, nextTagAr, nextTagEn, nextLogoUrl, JSON.stringify(nextTheme), accountId);

  // Sync business name setting with brand identity update
  const biz = getEffectiveBusinessSettings(accountId);
  db.prepare(
    `INSERT INTO settings (account_id, key, value_json, updated_at) VALUES (?, 'business', ?, ?)
     ON CONFLICT(account_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
  ).run(accountId, JSON.stringify({ ...biz, nameAr: nextNameAr, nameEn: nextNameEn }), new Date().toISOString());

  writeAuditLog({
    accountId,
    userId: req.authUser!.id,
    userName: req.authUser!.name,
    action: 'account.branding_update',
    entityType: 'account',
    entityId: accountId,
    details: { nameEn: nextNameEn, presetId: nextTheme.presetId, primaryColor: nextTheme.primaryColor },
  });

  res.json({ account: getAccountPublicRecord(accountId) });
});

app.post('/api/uploads/product-image', requireAuth, (req, res) => {
  const user = req.authUser!;
  if (!hasPermission(user, 'products.create') && !hasPermission(user, 'products.edit') && !hasPermission(user, 'branding.manage')) {
    res.status(403).json({ error: 'Permission denied for image upload' });
    return;
  }

  const dataUrl = String(req.body?.dataUrl || '');
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    res.status(400).json({ error: 'Invalid image format. Only PNG, JPEG, WEBP, or GIF images are supported.' });
    return;
  }

  const mime = match[1].toLowerCase();
  const base64Data = match[2];
  const buffer = Buffer.from(base64Data, 'base64');
  if (buffer.length === 0 || buffer.length > 3 * 1024 * 1024) {
    res.status(400).json({ error: 'Image size must be under 3 MB' });
    return;
  }

  // Magic-byte validation to ensure uploaded file is truly an image
  const isPng = buffer.length > 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isJpeg = buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isGif = buffer.length > 6 && buffer.subarray(0, 3).toString('ascii') === 'GIF';
  const isWebp =
    buffer.length > 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if (!(isPng || isJpeg || isGif || isWebp)) {
    res.status(400).json({ error: 'Uploaded file signature does not match a valid image' });
    return;
  }

  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : mime === 'image/gif' ? 'gif' : 'jpg';
  const safeAccountDir = user.accountId.replace(/[^a-zA-Z0-9_-]/g, '');
  const accountDir = path.resolve(UPLOADS_DIR, safeAccountDir);
  fs.mkdirSync(accountDir, { recursive: true });

  const fileName = `img-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  const targetPath = path.resolve(accountDir, fileName);
  if (!targetPath.startsWith(accountDir + path.sep)) {
    res.status(400).json({ error: 'Invalid upload path' });
    return;
  }

  fs.writeFileSync(targetPath, buffer);
  const imageUrl = `/uploads/${safeAccountDir}/${fileName}`;
  res.status(201).json({ imageUrl });
});

// ---------------------------------------------------------------------------
// DASHBOARD & ANALYTICS
// ---------------------------------------------------------------------------

app.get('/api/dashboard', requireAuth, (req, res) => {
  const user = req.authUser!;
  if (user.role === 'customer') {
    res.status(403).json({ error: 'Use customer portal endpoint' });
    return;
  }

  const accountId = user.accountId;
  const range = String(req.query.range || 'today');
  const from = req.query.from ? String(req.query.from) : undefined;
  const to = req.query.to ? String(req.query.to) : undefined;
  const { startIso, endIso } = getDateWindow(range, from, to);

  const canViewAllReports = hasPermission(user, 'reports.view') || hasPermission(user, 'reports.financial');
  const canViewFinancial = hasPermission(user, 'reports.financial');

  const salesQuery = canViewAllReports
    ? db.prepare(`SELECT * FROM sales WHERE account_id = ? AND created_at BETWEEN ? AND ? AND status != 'voided' ORDER BY created_at DESC`)
    : db.prepare(`SELECT * FROM sales WHERE account_id = ? AND created_at BETWEEN ? AND ? AND cashier_id = ? AND status != 'voided' ORDER BY created_at DESC`);

  const salesRows = (canViewAllReports
    ? salesQuery.all(accountId, startIso, endIso)
    : salesQuery.all(accountId, startIso, endIso, user.id)) as Array<Record<string, unknown>>;

  const returnsRow = db
    .prepare(`SELECT COALESCE(SUM(total_refund), 0) AS total_refund FROM returns WHERE account_id = ? AND created_at BETWEEN ? AND ?`)
    .get(accountId, startIso, endIso) as { total_refund: number };

  let grossSales = 0;
  let discounts = 0;
  let netSales = 0;
  let cogs = 0;
  const paymentBreakdown: Record<string, number> = {};

  for (const s of salesRows) {
    const sub = Number(s.subtotal || 0);
    const disc = Number(s.discount_amount || 0);
    const tot = Number(s.total_amount || 0);
    const cost = Number(s.cost_total || 0);
    grossSales = roundEgp(grossSales + sub);
    discounts = roundEgp(discounts + disc);
    netSales = roundEgp(netSales + tot);
    cogs = roundEgp(cogs + cost);
    try {
      const pms = JSON.parse(String(s.payment_methods_json || '[]')) as Array<{ method: string; amount: number }>;
      for (const pm of pms) {
        paymentBreakdown[pm.method] = roundEgp((paymentBreakdown[pm.method] || 0) + Number(pm.amount || 0));
      }
    } catch {
      // ignore malformed JSON
    }
  }

  const refunds = roundEgp(Number(returnsRow.total_refund || 0));
  const netAfterRefunds = roundEgp(netSales - refunds);

  const expensesRow = db
    .prepare(`SELECT COALESCE(SUM(amount), 0) AS total_exp FROM expenses WHERE account_id = ? AND status = 'approved' AND created_at BETWEEN ? AND ?`)
    .get(accountId, startIso, endIso) as { total_exp: number };
  const operatingExpenses = roundEgp(Number(expensesRow.total_exp || 0));
  const grossProfit = roundEgp(netAfterRefunds - cogs);
  const netProfit = roundEgp(grossProfit - operatingExpenses);

  const stockStats = db
    .prepare(
      `SELECT
        COALESCE(SUM(stock_qty * purchase_cost), 0) AS inventory_value,
        SUM(CASE WHEN stock_qty <= 0 THEN 1 ELSE 0 END) AS out_of_stock_count,
        SUM(CASE WHEN stock_qty > 0 AND stock_qty <= min_stock THEN 1 ELSE 0 END) AS low_stock_count
       FROM products WHERE account_id = ? AND is_archived = 0`,
    )
    .get(accountId) as { inventory_value: number; out_of_stock_count: number; low_stock_count: number };

  const activeShifts = db
    .prepare(
      `SELECT cs.*, u.name AS cashier_name, r.name_ar AS register_name_ar, r.name_en AS register_name_en
       FROM cash_shifts cs
       JOIN users u ON u.id = cs.user_id
       JOIN registers r ON r.id = cs.register_id
       WHERE cs.account_id = ? AND cs.status = 'open'`,
    )
    .all(accountId);

  const topProducts = canViewAllReports
    ? db
        .prepare(
          `SELECT si.product_id, si.product_name_ar, si.product_name_en, SUM(si.quantity - si.returned_qty) AS units_sold, SUM(si.line_total) AS revenue
           FROM sale_items si
           JOIN sales s ON s.id = si.sale_id
           WHERE s.account_id = ? AND s.created_at BETWEEN ? AND ?
           GROUP BY si.product_id
           ORDER BY revenue DESC LIMIT 6`,
        )
        .all(accountId, startIso, endIso)
    : [];

  const customerReceivables = canViewFinancial
    ? (db.prepare(`SELECT COALESCE(SUM(account_balance), 0) AS total FROM customers WHERE account_id = ? AND account_balance > 0`).get(accountId) as { total: number }).total
    : null;
  const supplierPayables = canViewFinancial
    ? (db.prepare(`SELECT COALESCE(SUM(balance), 0) AS total FROM suppliers WHERE account_id = ? AND balance > 0`).get(accountId) as { total: number }).total
    : null;

  const recentSales = salesRows.slice(0, 8).map((s) => ({
    id: s.id,
    invoiceNumber: s.invoice_number,
    totalAmount: s.total_amount,
    status: s.status,
    isDemo: Number(s.is_demo) === 1,
    createdAt: s.created_at,
    paymentMethods: JSON.parse(String(s.payment_methods_json || '[]')),
  }));

  res.json({
    range,
    window: { startIso, endIso },
    kpis: {
      transactionCount: salesRows.length,
      grossSales,
      netSales: netAfterRefunds,
      discounts,
      refunds,
      cogs: canViewFinancial ? cogs : null,
      grossProfit: canViewFinancial ? grossProfit : null,
      operatingExpenses: canViewFinancial ? operatingExpenses : null,
      netProfit: canViewFinancial ? netProfit : null,
      inventoryValue: canViewFinancial ? roundEgp(Number(stockStats.inventory_value || 0)) : null,
      lowStockCount: Number(stockStats.low_stock_count || 0),
      outOfStockCount: Number(stockStats.out_of_stock_count || 0),
      customerReceivables: canViewFinancial ? roundEgp(Number(customerReceivables || 0)) : null,
      supplierPayables: canViewFinancial ? roundEgp(Number(supplierPayables || 0)) : null,
    },
    paymentBreakdown,
    activeShifts,
    topProducts,
    recentSales,
    hasDemoData: salesRows.some((s) => Number(s.is_demo) === 1),
  });
});

// ---------------------------------------------------------------------------
// BRANCHES, REGISTERS & CATEGORIES
// ---------------------------------------------------------------------------

app.get('/api/meta', requireAuth, (req, res) => {
  const accountId = req.authUser!.accountId;
  const account = getAccountPublicRecord(accountId);
  const branches = db.prepare(`SELECT * FROM branches WHERE account_id = ? ORDER BY name_ar`).all(accountId);
  const warehouses = db.prepare(`SELECT * FROM warehouses WHERE account_id = ? ORDER BY name_ar`).all(accountId);
  const registers = db.prepare(`SELECT * FROM registers WHERE account_id = ? ORDER BY name_ar`).all(accountId);
  const categories = db.prepare(`SELECT * FROM categories WHERE account_id = ? ORDER BY sort_order, name_ar`).all(accountId);
  const business = getEffectiveBusinessSettings(accountId);
  const scanner = getSetting('scanner', {}, accountId);
  const receipt = getSetting('receipt', {}, accountId);
  const stockPolicy = getSetting('stockPolicy', {}, accountId);
  const paymentMethods = getEffectivePaymentMethods(accountId);
  res.json({
    account,
    branches,
    warehouses,
    registers,
    categories,
    settings: { business, scanner, receipt, stockPolicy, paymentMethods },
  });
});

app.post('/api/categories', requireAuth, requirePermission('products.create'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const nameAr = String(req.body?.nameAr || '').trim();
  const nameEn = String(req.body?.nameEn || nameAr).trim();
  if (!nameAr) {
    res.status(400).json({ error: 'Arabic category name is required' });
    return;
  }
  const id = `cat-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare(`INSERT INTO categories (id, account_id, name_ar, name_en, parent_id, sort_order) VALUES (?, ?, ?, ?, NULL, 99)`).run(
    id,
    accountId,
    nameAr,
    nameEn,
  );
  res.status(201).json({ id, account_id: accountId, name_ar: nameAr, name_en: nameEn });
});

// ---------------------------------------------------------------------------
// PRODUCTS & BARCODES
// ---------------------------------------------------------------------------

app.get('/api/products', requireAuth, (req, res) => {
  const accountId = req.authUser!.accountId;
  const includeArchived = req.query.archived === '1';
  const search = String(req.query.q || '').trim().toLowerCase();
  const categoryId = String(req.query.categoryId || '').trim();

  let sql = `SELECT p.*, c.name_ar AS category_name_ar, c.name_en AS category_name_en, s.name AS supplier_name
             FROM products p
             LEFT JOIN categories c ON c.id = p.category_id
             LEFT JOIN suppliers s ON s.id = p.supplier_id
             WHERE p.account_id = ?`;
  const params: Array<string | number | null> = [accountId];

  if (!includeArchived) {
    sql += ` AND p.is_archived = 0`;
  }
  if (categoryId) {
    sql += ` AND p.category_id = ?`;
    params.push(categoryId);
  }
  if (search) {
    sql += ` AND (lower(p.name_ar) LIKE ? OR lower(p.name_en) LIKE ? OR lower(p.sku) LIKE ? OR lower(p.barcode) LIKE ? OR lower(p.secondary_barcodes_json) LIKE ? OR lower(p.variants_json) LIKE ?)`;
    const pat = `%${search}%`;
    params.push(pat, pat, pat, pat, pat, pat);
  }
  sql += ` ORDER BY p.updated_at DESC`;

  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  const canSeeCost = hasPermission(req.authUser, 'reports.financial') || hasPermission(req.authUser, 'products.edit');

  const products = rows.map((r) => ({
    ...r,
    purchase_cost: canSeeCost ? Number(r.purchase_cost) : 0,
    secondary_barcodes: JSON.parse(String(r.secondary_barcodes_json || '[]')),
    variants: JSON.parse(String(r.variants_json || '[]')),
  }));
  res.json({ products });
});

app.get('/api/products/barcode/:code', requireAuth, (req, res) => {
  const accountId = req.authUser!.accountId;
  const code = String(req.params.code || '').trim();
  if (!code) {
    res.status(400).json({ error: 'Barcode is required' });
    return;
  }
  const rows = db
    .prepare(`SELECT * FROM products WHERE account_id = ? AND is_archived = 0 AND status = 'active'`)
    .all(accountId) as Array<Record<string, unknown>>;
  const found = rows.find((r) => {
    if (String(r.barcode) === code || String(r.sku) === code) return true;
    try {
      const sec = JSON.parse(String(r.secondary_barcodes_json || '[]')) as string[];
      return sec.includes(code);
    } catch {
      return false;
    }
  });
  if (!found) {
    res.status(404).json({ error: 'Barcode not found', barcode: code });
    return;
  }
  res.json({
    product: {
      ...found,
      secondary_barcodes: JSON.parse(String(found.secondary_barcodes_json || '[]')),
      variants: JSON.parse(String(found.variants_json || '[]')),
    },
  });
});

app.post('/api/products', requireAuth, requirePermission('products.create'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const b = req.body || {};
  const nameAr = String(b.nameAr || '').trim();
  const nameEn = String(b.nameEn || nameAr).trim();
  const sku = String(b.sku || '').trim();
  const barcode = String(b.barcode || '').trim();
  const sellingPrice = Number(b.sellingPrice);
  const purchaseCost = Number(b.purchaseCost || 0);
  const stockQty = Number(b.stockQty || 0);

  if (!nameAr || !sku || !barcode || !Number.isFinite(sellingPrice) || sellingPrice < 0) {
    res.status(400).json({ error: 'Arabic name, SKU, barcode, and valid selling price are required' });
    return;
  }

  const dupSku = db.prepare(`SELECT id FROM products WHERE account_id = ? AND sku = ?`).get(accountId, sku);
  if (dupSku) {
    res.status(409).json({ error: `SKU "${sku}" already exists` });
    return;
  }
  const dupBarcode = db
    .prepare(`SELECT id, name_ar FROM products WHERE account_id = ? AND barcode = ? AND is_archived = 0`)
    .get(accountId, barcode) as { id: string; name_ar: string } | undefined;
  if (dupBarcode && !b.allowDuplicateBarcode) {
    res.status(409).json({
      error: `Barcode "${barcode}" is already assigned to "${dupBarcode.name_ar}"`,
      duplicateProductId: dupBarcode.id,
    });
    return;
  }

  const id = `prd-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  const defaults = getDefaultBranchAndRegister(accountId);
  const secondaryBarcodes = Array.isArray(b.secondaryBarcodes) ? b.secondaryBarcodes : [];
  const variants = Array.isArray(b.variants)
    ? b.variants
        .filter((v: unknown) => v && typeof v === 'object' && (String((v as { attr?: string }).attr || '').trim() || String((v as { value?: string }).value || '').trim()))
        .map((v: { attr?: string; value?: string }) => ({
          attr: String(v.attr || 'Size').trim(),
          value: String(v.value || '').trim(),
        }))
    : [];
  const imageUrl = sanitizeImageUrl(b.imageUrl);

  withTransaction(() => {
    db.prepare(
      `INSERT INTO products (
        id, account_id, sku, barcode, secondary_barcodes_json, name_ar, name_en, category_id, brand,
        description_ar, description_en, image_url, supplier_id, purchase_cost, selling_price,
        wholesale_price, unit, tax_rate, stock_qty, min_stock, max_stock, shelf_location,
        variants_json, status, is_archived, is_demo, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 0, 0, ?, ?)`,
    ).run(
      id,
      accountId,
      sku,
      barcode,
      JSON.stringify(secondaryBarcodes),
      nameAr,
      nameEn,
      b.categoryId || null,
      String(b.brand || ''),
      String(b.descriptionAr || ''),
      String(b.descriptionEn || ''),
      imageUrl,
      b.supplierId || null,
      roundEgp(purchaseCost),
      roundEgp(sellingPrice),
      roundEgp(Number(b.wholesalePrice || sellingPrice)),
      String(b.unit || 'piece'),
      Number(b.taxRate || 0),
      stockQty,
      Number(b.minStock ?? 5),
      Number(b.maxStock ?? 200),
      String(b.shelfLocation || ''),
      JSON.stringify(variants),
      now,
      now,
    );

    if (stockQty !== 0) {
      db.prepare(
        `INSERT INTO inventory_movements (id, account_id, product_id, warehouse_id, branch_id, change_qty, previous_qty, new_qty, reason, source_type, source_id, user_id, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'initial_stock', 'product_create', ?, ?, 'Initial product stock', ?)`,
      ).run(crypto.randomUUID(), accountId, id, defaults.warehouseId, defaults.branchId, stockQty, stockQty, id, req.authUser!.id, now);
    }

    writeAuditLog({
      accountId,
      userId: req.authUser!.id,
      userName: req.authUser!.name,
      action: 'product.create',
      entityType: 'product',
      entityId: id,
      details: { sku, barcode, nameAr, sellingPrice, variantsCount: variants.length },
    });
  });

  const created = db.prepare(`SELECT * FROM products WHERE id = ?`).get(id) as Record<string, unknown>;
  res.status(201).json({
    product: {
      ...created,
      secondary_barcodes: JSON.parse(String(created.secondary_barcodes_json || '[]')),
      variants: JSON.parse(String(created.variants_json || '[]')),
    },
  });
});

app.put('/api/products/:id', requireAuth, requirePermission('products.edit'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const id = String(req.params.id);
  const existing = db.prepare(`SELECT * FROM products WHERE id = ? AND account_id = ?`).get(id, accountId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Product not found' });
    return;
  }
  const b = req.body || {};
  const now = new Date().toISOString();
  const defaults = getDefaultBranchAndRegister(accountId);

  const sku = String(b.sku ?? existing.sku).trim();
  const dupSku = db
    .prepare(`SELECT id FROM products WHERE account_id = ? AND sku = ? AND id != ?`)
    .get(accountId, sku, id);
  if (dupSku) {
    res.status(409).json({ error: `SKU "${sku}" already exists` });
    return;
  }

  const barcode = String(b.barcode ?? existing.barcode).trim();
  const dupBarcode = db
    .prepare(`SELECT id, name_ar FROM products WHERE account_id = ? AND barcode = ? AND id != ? AND is_archived = 0`)
    .get(accountId, barcode, id) as { id: string; name_ar: string } | undefined;
  if (dupBarcode && !b.allowDuplicateBarcode) {
    res.status(409).json({ error: `Barcode "${barcode}" is already assigned to "${dupBarcode.name_ar}"` });
    return;
  }

  const nextImageUrl = b.imageUrl !== undefined ? sanitizeImageUrl(b.imageUrl) : String(existing.image_url || '');
  const nextVariants = Array.isArray(b.variants)
    ? b.variants
        .filter((v: unknown) => v && typeof v === 'object' && (String((v as { attr?: string }).attr || '').trim() || String((v as { value?: string }).value || '').trim()))
        .map((v: { attr?: string; value?: string }) => ({
          attr: String(v.attr || 'Size').trim(),
          value: String(v.value || '').trim(),
        }))
    : JSON.parse(String(existing.variants_json || '[]'));

  const prevStock = Number(existing.stock_qty || 0);
  const nextStock =
    b.stockQty !== undefined && Number.isFinite(Number(b.stockQty)) ? roundEgp(Number(b.stockQty)) : prevStock;
  const stockDelta = roundEgp(nextStock - prevStock);

  withTransaction(() => {
    db.prepare(
      `UPDATE products SET
        name_ar = ?, name_en = ?, sku = ?, barcode = ?, secondary_barcodes_json = ?,
        category_id = ?, brand = ?, description_ar = ?, description_en = ?, image_url = ?,
        supplier_id = ?, purchase_cost = ?, selling_price = ?, wholesale_price = ?, unit = ?,
        tax_rate = ?, stock_qty = ?, min_stock = ?, max_stock = ?, shelf_location = ?,
        variants_json = ?, status = ?, updated_at = ?
       WHERE id = ? AND account_id = ?`,
    ).run(
      String(b.nameAr ?? existing.name_ar),
      String(b.nameEn ?? existing.name_en),
      sku,
      barcode,
      JSON.stringify(
        Array.isArray(b.secondaryBarcodes)
          ? b.secondaryBarcodes
          : JSON.parse(String(existing.secondary_barcodes_json || '[]')),
      ),
      b.categoryId !== undefined ? b.categoryId || null : existing.category_id,
      String(b.brand ?? existing.brand),
      String(b.descriptionAr ?? existing.description_ar ?? ''),
      String(b.descriptionEn ?? existing.description_en ?? ''),
      nextImageUrl,
      b.supplierId !== undefined ? b.supplierId || null : existing.supplier_id,
      roundEgp(Number(b.purchaseCost ?? existing.purchase_cost)),
      roundEgp(Number(b.sellingPrice ?? existing.selling_price)),
      roundEgp(Number(b.wholesalePrice ?? existing.wholesale_price)),
      String(b.unit ?? existing.unit),
      Number(b.taxRate ?? existing.tax_rate),
      nextStock,
      Number(b.minStock ?? existing.min_stock),
      Number(b.maxStock ?? existing.max_stock),
      String(b.shelfLocation ?? existing.shelf_location),
      JSON.stringify(nextVariants),
      b.status === 'inactive' ? 'inactive' : 'active',
      now,
      id,
      accountId,
    );

    if (stockDelta !== 0) {
      db.prepare(
        `INSERT INTO inventory_movements (id, account_id, product_id, warehouse_id, branch_id, change_qty, previous_qty, new_qty, reason, source_type, source_id, user_id, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'product_edit', 'product_update', ?, ?, 'تعديل الكمية من بطاقة المنتج', ?)`,
      ).run(
        crypto.randomUUID(),
        accountId,
        id,
        defaults.warehouseId,
        defaults.branchId,
        stockDelta,
        prevStock,
        nextStock,
        id,
        req.authUser!.id,
        now,
      );
    }

    writeAuditLog({
      accountId,
      userId: req.authUser!.id,
      userName: req.authUser!.name,
      action: 'product.update',
      entityType: 'product',
      entityId: id,
      details: { sellingPrice: b.sellingPrice, barcode, stockDelta, variantsCount: nextVariants.length },
    });
  });

  const updated = db.prepare(`SELECT * FROM products WHERE id = ? AND account_id = ?`).get(id, accountId) as Record<
    string,
    unknown
  >;
  res.json({
    product: {
      ...updated,
      secondary_barcodes: JSON.parse(String(updated.secondary_barcodes_json || '[]')),
      variants: JSON.parse(String(updated.variants_json || '[]')),
    },
  });
});

app.post('/api/products/:id/archive', requireAuth, requirePermission('products.delete'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const id = String(req.params.id);
  const archived = req.body?.archived !== false ? 1 : 0;
  db.prepare(`UPDATE products SET is_archived = ?, updated_at = ? WHERE id = ? AND account_id = ?`).run(
    archived,
    new Date().toISOString(),
    id,
    accountId,
  );
  writeAuditLog({
    accountId,
    userId: req.authUser!.id,
    userName: req.authUser!.name,
    action: archived ? 'product.archive' : 'product.restore',
    entityType: 'product',
    entityId: id,
  });
  res.json({ ok: true });
});

app.post('/api/products/bulk-import', requireAuth, requirePermission('products.create'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (items.length === 0) {
    res.status(400).json({ error: 'No items provided' });
    return;
  }
  const now = new Date().toISOString();
  let imported = 0;
  let skipped = 0;

  withTransaction(() => {
    const stmt = db.prepare(
      `INSERT INTO products (
        id, account_id, sku, barcode, secondary_barcodes_json, name_ar, name_en, category_id, brand,
        description_ar, description_en, image_url, supplier_id, purchase_cost, selling_price,
        wholesale_price, unit, tax_rate, stock_qty, min_stock, max_stock, shelf_location,
        variants_json, status, is_archived, is_demo, created_at, updated_at
      ) VALUES (?, ?, ?, ?, '[]', ?, ?, NULL, '', '', '', '', NULL, ?, ?, ?, ?, 0, ?, 5, 200, '', '[]', 'active', 0, 0, ?, ?)`,
    );

    for (const raw of items) {
      const sku = String(raw.sku || '').trim();
      const barcode = String(raw.barcode || '').trim();
      const nameAr = String(raw.nameAr || '').trim();
      if (!sku || !barcode || !nameAr) {
        skipped += 1;
        continue;
      }
      const exists = db
        .prepare(`SELECT id FROM products WHERE account_id = ? AND (sku = ? OR barcode = ?)`)
        .get(accountId, sku, barcode);
      if (exists) {
        skipped += 1;
        continue;
      }
      const id = `prd-${crypto.randomUUID().slice(0, 8)}`;
      const price = roundEgp(Number(raw.sellingPrice || 0));
      const cost = roundEgp(Number(raw.purchaseCost || 0));
      const qty = Number(raw.stockQty || 0);
      stmt.run(id, accountId, sku, barcode, nameAr, String(raw.nameEn || nameAr), cost, price, price, String(raw.unit || 'piece'), qty, now, now);
      imported += 1;
    }
  });

  res.json({ imported, skipped });
});

// ---------------------------------------------------------------------------
// INVENTORY MOVEMENTS & ADJUSTMENTS
// ---------------------------------------------------------------------------

app.get('/api/inventory/movements', requireAuth, requirePermission('inventory.view'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const productId = req.query.productId ? String(req.query.productId) : null;
  const rows = productId
    ? db
        .prepare(
          `SELECT im.*, p.name_ar, p.name_en, p.sku, u.name AS user_name
           FROM inventory_movements im
           JOIN products p ON p.id = im.product_id
           LEFT JOIN users u ON u.id = im.user_id
           WHERE im.account_id = ? AND im.product_id = ? ORDER BY im.created_at DESC LIMIT 200`,
        )
        .all(accountId, productId)
    : db
        .prepare(
          `SELECT im.*, p.name_ar, p.name_en, p.sku, u.name AS user_name
           FROM inventory_movements im
           JOIN products p ON p.id = im.product_id
           LEFT JOIN users u ON u.id = im.user_id
           WHERE im.account_id = ?
           ORDER BY im.created_at DESC LIMIT 200`,
        )
        .all(accountId);
  res.json({ movements: rows });
});

app.post('/api/inventory/adjust', requireAuth, requirePermission('inventory.adjust'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const defaults = getDefaultBranchAndRegister(accountId);
  const productId = String(req.body?.productId || '');
  const delta = Number(req.body?.changeQty);
  const reason = String(req.body?.reason || '').trim();
  const notes = String(req.body?.notes || '').trim();
  const branchId = String(req.body?.branchId || defaults.branchId);
  const warehouseId = String(req.body?.warehouseId || defaults.warehouseId);

  if (!productId || !Number.isFinite(delta) || delta === 0 || !reason) {
    res.status(400).json({ error: 'Product, non-zero quantity change, and reason are required' });
    return;
  }

  const now = new Date().toISOString();
  const result = withTransaction(() => {
    const prod = db.prepare(`SELECT id, stock_qty, name_ar FROM products WHERE id = ? AND account_id = ?`).get(productId, accountId) as
      | { id: string; stock_qty: number; name_ar: string }
      | undefined;
    if (!prod) {
      throw new Error('PRODUCT_NOT_FOUND');
    }
    const previousQty = Number(prod.stock_qty);
    const newQty = roundEgp(previousQty + delta);

    db.prepare(`UPDATE products SET stock_qty = ?, updated_at = ? WHERE id = ? AND account_id = ?`).run(
      newQty,
      now,
      productId,
      accountId,
    );
    db.prepare(
      `INSERT INTO inventory_movements (id, account_id, product_id, warehouse_id, branch_id, change_qty, previous_qty, new_qty, reason, source_type, source_id, user_id, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual_adjustment', '', ?, ?, ?)`,
    ).run(crypto.randomUUID(), accountId, productId, warehouseId, branchId, delta, previousQty, newQty, reason, req.authUser!.id, notes, now);

    writeAuditLog({
      accountId,
      userId: req.authUser!.id,
      userName: req.authUser!.name,
      action: 'inventory.adjust',
      entityType: 'product',
      entityId: productId,
      details: { previousQty, newQty, delta, reason, notes },
    });
    return { previousQty, newQty };
  });

  res.json(result);
});

// ---------------------------------------------------------------------------
// SUPPLIERS & PURCHASE ORDERS
// ---------------------------------------------------------------------------

app.get('/api/suppliers', requireAuth, requirePermission('inventory.view'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const suppliers = db.prepare(`SELECT * FROM suppliers WHERE account_id = ? ORDER BY name`).all(accountId);
  res.json({ suppliers });
});

app.post('/api/suppliers', requireAuth, requirePermission('purchases.create'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const b = req.body || {};
  const name = String(b.name || '').trim();
  if (!name) {
    res.status(400).json({ error: 'Supplier name is required' });
    return;
  }
  const id = `sup-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO suppliers (id, account_id, name, contact_person, phone, email, address, tax_id, payment_terms, balance, notes, is_demo, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?)`,
  ).run(
    id,
    accountId,
    name,
    String(b.contactPerson || ''),
    String(b.phone || ''),
    String(b.email || ''),
    String(b.address || ''),
    String(b.taxId || ''),
    String(b.paymentTerms || 'Cash / 30 Days'),
    String(b.notes || ''),
    now,
  );
  res.status(201).json({ supplier: db.prepare(`SELECT * FROM suppliers WHERE id = ? AND account_id = ?`).get(id, accountId) });
});

app.post('/api/suppliers/:id/pay', requireAuth, requirePermission('purchases.approve'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const id = String(req.params.id);
  const amount = roundEgp(Number(req.body?.amount || 0));
  if (amount <= 0) {
    res.status(400).json({ error: 'Payment amount must be positive' });
    return;
  }
  withTransaction(() => {
    const sup = db
      .prepare(`SELECT * FROM suppliers WHERE id = ? AND account_id = ?`)
      .get(id, accountId) as { balance: number; name: string } | undefined;
    if (!sup) throw new Error('NOT_FOUND');
    const newBal = roundEgp(Math.max(0, Number(sup.balance) - amount));
    db.prepare(`UPDATE suppliers SET balance = ? WHERE id = ? AND account_id = ?`).run(newBal, id, accountId);
    writeAuditLog({
      accountId,
      userId: req.authUser!.id,
      userName: req.authUser!.name,
      action: 'supplier.payment',
      entityType: 'supplier',
      entityId: id,
      details: { amount, newBalance: newBal },
    });
  });
  res.json({ supplier: db.prepare(`SELECT * FROM suppliers WHERE id = ? AND account_id = ?`).get(id, accountId) });
});

app.get('/api/purchase-orders', requireAuth, requirePermission('inventory.view'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const pos = db
    .prepare(
      `SELECT po.*, s.name AS supplier_name, u.name AS created_by_name
       FROM purchase_orders po
       JOIN suppliers s ON s.id = po.supplier_id
       LEFT JOIN users u ON u.id = po.created_by
       WHERE po.account_id = ?
       ORDER BY po.created_at DESC`,
    )
    .all(accountId) as Array<Record<string, unknown>>;

  const itemsStmt = db.prepare(
    `SELECT poi.*, p.name_ar, p.name_en, p.sku
     FROM purchase_order_items poi
     JOIN products p ON p.id = poi.product_id
     WHERE poi.po_id = ?`,
  );

  const enriched = pos.map((po) => ({
    ...po,
    items: itemsStmt.all(String(po.id)),
  }));
  res.json({ purchaseOrders: enriched });
});

app.post('/api/purchase-orders', requireAuth, requirePermission('purchases.create'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const defaults = getDefaultBranchAndRegister(accountId);
  const b = req.body || {};
  const supplierId = String(b.supplierId || '');
  const items = Array.isArray(b.items) ? b.items : [];
  if (!supplierId || items.length === 0) {
    res.status(400).json({ error: 'Supplier and at least one item are required' });
    return;
  }
  const supCheck = db.prepare(`SELECT id FROM suppliers WHERE id = ? AND account_id = ?`).get(supplierId, accountId);
  if (!supCheck) {
    res.status(404).json({ error: 'Supplier not found in this business account' });
    return;
  }

  const poId = `po-${crypto.randomUUID().slice(0, 8)}`;
  const poNumber = `PO-${new Date().getFullYear()}-${String(Math.floor(1000 + Math.random() * 9000))}`;
  const now = new Date().toISOString();
  const status = b.submitForApproval ? 'approved' : 'draft';

  let subtotal = 0;
  for (const it of items) {
    subtotal = roundEgp(subtotal + Number(it.orderedQty) * Number(it.unitCost));
  }
  const discountAmount = roundEgp(Number(b.discountAmount || 0));
  const taxAmount = roundEgp(Number(b.taxAmount || 0));
  const totalAmount = roundEgp(Math.max(0, subtotal - discountAmount + taxAmount));

  withTransaction(() => {
    db.prepare(
      `INSERT INTO purchase_orders (id, account_id, po_number, supplier_id, branch_id, status, subtotal, discount_amount, tax_amount, total_amount, paid_amount, notes, created_by, approved_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
    ).run(
      poId,
      accountId,
      poNumber,
      supplierId,
      String(b.branchId || defaults.branchId),
      status,
      subtotal,
      discountAmount,
      taxAmount,
      totalAmount,
      String(b.notes || ''),
      req.authUser!.id,
      status === 'approved' ? req.authUser!.id : null,
      now,
    );

    const itemStmt = db.prepare(
      `INSERT INTO purchase_order_items (id, po_id, product_id, ordered_qty, received_qty, unit_cost, line_total)
       VALUES (?, ?, ?, ?, 0, ?, ?)`,
    );
    for (const it of items) {
      const qty = Number(it.orderedQty);
      const cost = roundEgp(Number(it.unitCost));
      itemStmt.run(crypto.randomUUID(), poId, String(it.productId), qty, cost, roundEgp(qty * cost));
    }
  });

  res.status(201).json({ poId, poNumber });
});

app.post('/api/purchase-orders/:id/receive', requireAuth, requirePermission('purchases.approve'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const defaults = getDefaultBranchAndRegister(accountId);
  const poId = String(req.params.id);
  const receipts = Array.isArray(req.body?.items) ? req.body.items : [];
  const paidNow = roundEgp(Number(req.body?.paidAmount || 0));
  const now = new Date().toISOString();

  const outcome = withTransaction(() => {
    const po = db
      .prepare(`SELECT * FROM purchase_orders WHERE id = ? AND account_id = ?`)
      .get(poId, accountId) as Record<string, unknown> | undefined;
    if (!po) throw new Error('PO not found');
    if (po.status === 'received' || po.status === 'cancelled') {
      throw new Error(`PO is already ${po.status}`);
    }

    const poItems = db.prepare(`SELECT * FROM purchase_order_items WHERE po_id = ?`).all(poId) as Array<
      Record<string, unknown>
    >;
    const receiptMap = new Map<string, number>();
    for (const r of receipts) {
      receiptMap.set(String(r.poItemId), Math.max(0, Number(r.receiveQty || 0)));
    }

    let receivedValueTotal = 0;
    let allFullyReceived = true;

    for (const item of poItems) {
      const itemId = String(item.id);
      const remaining = roundEgp(Number(item.ordered_qty) - Number(item.received_qty));
      const recvQty = receiptMap.has(itemId) ? Math.min(remaining, receiptMap.get(itemId)!) : remaining;
      if (recvQty > 0) {
        const newReceived = roundEgp(Number(item.received_qty) + recvQty);
        db.prepare(`UPDATE purchase_order_items SET received_qty = ? WHERE id = ?`).run(newReceived, itemId);

        const prod = db
          .prepare(`SELECT stock_qty FROM products WHERE id = ? AND account_id = ?`)
          .get(String(item.product_id), accountId) as { stock_qty: number };
        const prevQty = Number(prod.stock_qty);
        const newQty = roundEgp(prevQty + recvQty);
        const unitCost = roundEgp(Number(item.unit_cost));

        db.prepare(`UPDATE products SET stock_qty = ?, purchase_cost = ?, updated_at = ? WHERE id = ? AND account_id = ?`).run(
          newQty,
          unitCost,
          now,
          String(item.product_id),
          accountId,
        );
        db.prepare(
          `INSERT INTO inventory_movements (id, account_id, product_id, warehouse_id, branch_id, change_qty, previous_qty, new_qty, reason, source_type, source_id, user_id, notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'purchase_receive', 'purchase_order', ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          accountId,
          String(item.product_id),
          defaults.warehouseId,
          String(po.branch_id),
          recvQty,
          prevQty,
          newQty,
          poId,
          req.authUser!.id,
          `Received from ${String(po.po_number)}`,
          now,
        );

        receivedValueTotal = roundEgp(receivedValueTotal + recvQty * unitCost);
      }
      const updatedItem = db.prepare(`SELECT ordered_qty, received_qty FROM purchase_order_items WHERE id = ?`).get(itemId) as {
        ordered_qty: number;
        received_qty: number;
      };
      if (updatedItem.received_qty < updatedItem.ordered_qty) {
        allFullyReceived = false;
      }
    }

    const nextStatus = allFullyReceived ? 'received' : 'partial';
    const newPaid = roundEgp(Number(po.paid_amount || 0) + paidNow);
    db.prepare(`UPDATE purchase_orders SET status = ?, paid_amount = ?, received_at = ? WHERE id = ? AND account_id = ?`).run(
      nextStatus,
      newPaid,
      now,
      poId,
      accountId,
    );

    const payableDelta = roundEgp(Math.max(0, receivedValueTotal - paidNow));
    if (payableDelta > 0) {
      db.prepare(`UPDATE suppliers SET balance = balance + ? WHERE id = ? AND account_id = ?`).run(
        payableDelta,
        String(po.supplier_id),
        accountId,
      );
    }

    writeAuditLog({
      accountId,
      userId: req.authUser!.id,
      userName: req.authUser!.name,
      action: 'purchase_order.receive',
      entityType: 'purchase_order',
      entityId: poId,
      details: { nextStatus, receivedValueTotal, paidNow },
    });

    return { status: nextStatus, receivedValueTotal };
  });

  res.json(outcome);
});

// ---------------------------------------------------------------------------
// CUSTOMERS & CUSTOMER SELF-SERVICE PORTAL
// ---------------------------------------------------------------------------

app.get('/api/customers', requireAuth, requirePermission('customers.view'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const q = String(req.query.q || '').trim().toLowerCase();
  const rows = q
    ? db
        .prepare(
          `SELECT * FROM customers
           WHERE account_id = ? AND (lower(code) LIKE ? OR lower(full_name) LIKE ? OR phone LIKE ?)
           ORDER BY CASE WHEN lower(code) = ? THEN 0 WHEN lower(code) LIKE ? THEN 1 ELSE 2 END, created_at DESC`,
        )
        .all(accountId, `%${q}%`, `%${q}%`, `%${q}%`, q, `${q}%`)
    : db.prepare(`SELECT * FROM customers WHERE account_id = ? ORDER BY created_at DESC`).all(accountId);
  res.json({ customers: rows });
});

app.get('/api/customers/by-code/:code', requireAuth, (req, res) => {
  if (!hasPermission(req.authUser, 'customers.view') && !hasPermission(req.authUser, 'sales.create')) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const accountId = req.authUser!.accountId;
  const code = String(req.params.code || '').trim();
  if (!code) {
    res.status(400).json({ error: 'Customer code or phone is required' });
    return;
  }
  const customer = db
    .prepare(`SELECT * FROM customers WHERE account_id = ? AND (lower(code) = lower(?) OR phone = ?) LIMIT 1`)
    .get(accountId, code, code);
  if (!customer) {
    res.status(404).json({ error: 'Customer code not found' });
    return;
  }
  res.json({ customer });
});

app.post('/api/customers', requireAuth, requirePermission('customers.manage'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const b = req.body || {};
  const fullName = String(b.fullName || '').trim();
  const phone = String(b.phone || '').trim();
  if (!fullName || !phone) {
    res.status(400).json({ error: 'Customer full name and phone are required' });
    return;
  }
  const id = `cust-${crypto.randomUUID().slice(0, 8)}`;
  const code = generateUniqueCustomerCode(accountId, b.code ? String(b.code) : undefined);
  const preferredPaymentMethod = normalizePaymentMethod(b.preferredPaymentMethod);
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO customers (id, account_id, code, full_name, phone, email, address, customer_group, preferred_payment_method, discount_percent, loyalty_points, account_balance, credit_limit, notes, is_demo, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, 0, ?)`,
  ).run(
    id,
    accountId,
    code,
    fullName,
    phone,
    String(b.email || ''),
    String(b.address || ''),
    String(b.customerGroup || 'retail'),
    preferredPaymentMethod,
    Number(b.discountPercent || 0),
    roundEgp(Number(b.creditLimit || 0)),
    String(b.notes || ''),
    now,
  );
  res.status(201).json({ customer: db.prepare(`SELECT * FROM customers WHERE id = ?`).get(id) });
});

app.post('/api/customers/quick', requireAuth, requirePermission('sales.create'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const b = req.body || {};
  const fullName = String(b.fullName || '').trim();
  const phone = String(b.phone || '').trim();
  const preferredPaymentMethod = normalizePaymentMethod(b.preferredPaymentMethod);
  if (!fullName || !phone) {
    res.status(400).json({ error: 'Customer full name and phone are required' });
    return;
  }

  const existingByPhone = db
    .prepare(`SELECT * FROM customers WHERE account_id = ? AND phone = ? LIMIT 1`)
    .get(accountId, phone);
  if (existingByPhone) {
    res.status(409).json({
      error: 'A customer with this phone number is already registered',
      existingCustomer: existingByPhone,
    });
    return;
  }

  const id = `cust-${crypto.randomUUID().slice(0, 8)}`;
  const code = generateUniqueCustomerCode(accountId, b.code ? String(b.code) : undefined);
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO customers (id, account_id, code, full_name, phone, email, address, customer_group, preferred_payment_method, discount_percent, loyalty_points, account_balance, credit_limit, notes, is_demo, created_at)
     VALUES (?, ?, ?, ?, ?, '', '', 'retail', ?, 0, 0, 0, 0, ?, 0, ?)`,
  ).run(id, accountId, code, fullName, phone, preferredPaymentMethod, String(b.notes || 'تسجيل سريع من الكاشير'), now);

  writeAuditLog({
    accountId,
    userId: req.authUser!.id,
    userName: req.authUser!.name,
    action: 'customer.quick_create',
    entityType: 'customer',
    entityId: id,
    details: { code, fullName, phone, preferredPaymentMethod },
  });

  res.status(201).json({ customer: db.prepare(`SELECT * FROM customers WHERE id = ?`).get(id) });
});

app.put('/api/customers/:id', requireAuth, requirePermission('customers.manage'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const id = String(req.params.id);
  const existing = db
    .prepare(`SELECT * FROM customers WHERE id = ? AND account_id = ?`)
    .get(id, accountId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Customer not found' });
    return;
  }
  const b = req.body || {};
  db.prepare(
    `UPDATE customers SET full_name = ?, phone = ?, email = ?, address = ?, preferred_payment_method = ?, discount_percent = ?, credit_limit = ?, notes = ? WHERE id = ? AND account_id = ?`,
  ).run(
    String(b.fullName ?? existing.full_name).trim(),
    String(b.phone ?? existing.phone).trim(),
    String(b.email ?? existing.email),
    String(b.address ?? existing.address),
    b.preferredPaymentMethod !== undefined
      ? normalizePaymentMethod(b.preferredPaymentMethod)
      : String(existing.preferred_payment_method || 'cash'),
    Number(b.discountPercent ?? existing.discount_percent),
    roundEgp(Number(b.creditLimit ?? existing.credit_limit)),
    String(b.notes ?? existing.notes),
    id,
    accountId,
  );
  res.json({ customer: db.prepare(`SELECT * FROM customers WHERE id = ?`).get(id) });
});

app.post('/api/customers/:id/pay', requireAuth, requirePermission('customers.manage'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const id = String(req.params.id);
  const amount = roundEgp(Number(req.body?.amount || 0));
  if (amount <= 0) {
    res.status(400).json({ error: 'Payment amount must be positive' });
    return;
  }
  withTransaction(() => {
    const c = db
      .prepare(`SELECT account_balance FROM customers WHERE id = ? AND account_id = ?`)
      .get(id, accountId) as { account_balance: number } | undefined;
    if (!c) throw new Error('Customer not found');
    const newBalance = roundEgp(Math.max(0, Number(c.account_balance) - amount));
    db.prepare(`UPDATE customers SET account_balance = ? WHERE id = ? AND account_id = ?`).run(newBalance, id, accountId);
    writeAuditLog({
      accountId,
      userId: req.authUser!.id,
      userName: req.authUser!.name,
      action: 'customer.payment',
      entityType: 'customer',
      entityId: id,
      details: { amount, newBalance },
    });
  });
  res.json({ customer: db.prepare(`SELECT * FROM customers WHERE id = ?`).get(id) });
});

app.get('/api/customer-portal/me', requireAuth, (req, res) => {
  const user = req.authUser!;
  if (user.role !== 'customer') {
    res.status(403).json({ error: 'Customer portal is for customer accounts only' });
    return;
  }
  const customer = db
    .prepare(`SELECT * FROM customers WHERE account_id = ? AND user_id = ? LIMIT 1`)
    .get(user.accountId, user.id) as Record<string, unknown> | undefined;
  if (!customer) {
    res.json({ customer: null, purchases: [], loyaltyHistory: [] });
    return;
  }
  const purchases = db
    .prepare(`SELECT * FROM sales WHERE account_id = ? AND customer_id = ? ORDER BY created_at DESC LIMIT 50`)
    .all(user.accountId, String(customer.id));
  const loyaltyHistory = db
    .prepare(`SELECT * FROM loyalty_transactions WHERE account_id = ? AND customer_id = ? ORDER BY created_at DESC LIMIT 50`)
    .all(user.accountId, String(customer.id));
  res.json({ customer, purchases, loyaltyHistory });
});

// ---------------------------------------------------------------------------
// CASH SHIFTS & MOVEMENTS
// ---------------------------------------------------------------------------

app.get('/api/shifts', requireAuth, (req, res) => {
  const user = req.authUser!;
  if (user.role === 'customer') {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const accountId = user.accountId;
  const canViewAll = hasPermission(user, 'reports.view') || hasPermission(user, 'reports.financial');
  const shifts = canViewAll
    ? db
        .prepare(
          `SELECT cs.*, u.name AS cashier_name, r.name_ar AS register_name_ar, r.name_en AS register_name_en
           FROM cash_shifts cs
           JOIN users u ON u.id = cs.user_id
           JOIN registers r ON r.id = cs.register_id
           WHERE cs.account_id = ?
           ORDER BY cs.opened_at DESC LIMIT 50`,
        )
        .all(accountId)
    : db
        .prepare(
          `SELECT cs.*, u.name AS cashier_name, r.name_ar AS register_name_ar, r.name_en AS register_name_en
           FROM cash_shifts cs
           JOIN users u ON u.id = cs.user_id
           JOIN registers r ON r.id = cs.register_id
           WHERE cs.account_id = ? AND cs.user_id = ?
           ORDER BY cs.opened_at DESC LIMIT 30`,
        )
        .all(accountId, user.id);

  res.json({ shifts });
});

app.post('/api/shifts/open', requireAuth, requirePermission('cash.open'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const defaults = getDefaultBranchAndRegister(accountId);
  const registerId = String(req.body?.registerId || req.authUser!.registerId || defaults.registerId);
  const branchId = String(req.body?.branchId || req.authUser!.branchId || defaults.branchId);
  const openingCash = roundEgp(Math.max(0, Number(req.body?.openingCash || 0)));

  const alreadyOpen = db
    .prepare(`SELECT id FROM cash_shifts WHERE account_id = ? AND user_id = ? AND status = 'open' LIMIT 1`)
    .get(accountId, req.authUser!.id);
  if (alreadyOpen) {
    res.status(409).json({ error: 'You already have an open cashier shift' });
    return;
  }

  const shiftId = `shf-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO cash_shifts (id, account_id, register_id, branch_id, user_id, status, opening_cash, expected_cash, notes, opened_at)
     VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)`,
  ).run(shiftId, accountId, registerId, branchId, req.authUser!.id, openingCash, openingCash, String(req.body?.notes || ''), now);

  writeAuditLog({
    accountId,
    userId: req.authUser!.id,
    userName: req.authUser!.name,
    action: 'shift.open',
    entityType: 'cash_shift',
    entityId: shiftId,
    details: { registerId, openingCash },
  });

  res.status(201).json({ shift: db.prepare(`SELECT * FROM cash_shifts WHERE id = ?`).get(shiftId) });
});

app.post('/api/shifts/:id/movement', requireAuth, requirePermission('cash.open'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const shiftId = String(req.params.id);
  const type = String(req.body?.type || '');
  const amount = roundEgp(Number(req.body?.amount || 0));
  const reason = String(req.body?.reason || '').trim();

  if (!['deposit', 'withdrawal', 'correction'].includes(type) || amount <= 0 || !reason) {
    res.status(400).json({ error: 'Valid movement type, positive amount, and reason are required' });
    return;
  }
  if (type === 'correction' && !hasPermission(req.authUser, 'reports.financial') && req.authUser!.role !== 'supervisor') {
    res.status(403).json({ error: 'Supervisor or owner authorization required for cash corrections' });
    return;
  }

  const shift = db.prepare(`SELECT * FROM cash_shifts WHERE id = ? AND account_id = ? AND status = 'open'`).get(shiftId, accountId);
  if (!shift) {
    res.status(404).json({ error: 'Open shift not found' });
    return;
  }

  db.prepare(
    `INSERT INTO cash_movements (id, account_id, shift_id, type, amount, reason, user_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(crypto.randomUUID(), accountId, shiftId, type, amount, reason, req.authUser!.id, new Date().toISOString());

  res.json({ ok: true });
});

app.post('/api/shifts/:id/close', requireAuth, requirePermission('cash.close'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const shiftId = String(req.params.id);
  const actualCash = roundEgp(Math.max(0, Number(req.body?.actualCash ?? 0)));
  const discrepancyReason = String(req.body?.discrepancyReason || '').trim();

  const shift = db
    .prepare(`SELECT * FROM cash_shifts WHERE id = ? AND account_id = ?`)
    .get(shiftId, accountId) as Record<string, unknown> | undefined;
  if (!shift || shift.status !== 'open') {
    res.status(404).json({ error: 'Open shift not found' });
    return;
  }
  if (String(shift.user_id) !== req.authUser!.id && !hasPermission(req.authUser, 'reports.view')) {
    res.status(403).json({ error: 'Cannot close another cashier shift' });
    return;
  }

  const shiftSales = db.prepare(`SELECT payment_methods_json FROM sales WHERE shift_id = ? AND account_id = ?`).all(shiftId, accountId) as Array<{
    payment_methods_json: string;
  }>;
  let cashSales = 0;
  for (const s of shiftSales) {
    try {
      const pms = JSON.parse(s.payment_methods_json) as Array<{ method: string; amount: number }>;
      for (const pm of pms) {
        if (pm.method === 'cash') cashSales = roundEgp(cashSales + Number(pm.amount || 0));
      }
    } catch {
      // ignore
    }
  }

  const movs = db.prepare(`SELECT type, amount FROM cash_movements WHERE shift_id = ? AND account_id = ?`).all(shiftId, accountId) as Array<{
    type: string;
    amount: number;
  }>;
  let deposits = 0;
  let withdrawals = 0;
  for (const m of movs) {
    if (m.type === 'deposit') deposits = roundEgp(deposits + Number(m.amount));
    if (m.type === 'withdrawal') withdrawals = roundEgp(withdrawals + Number(m.amount));
  }

  const shiftExpenses = db
    .prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE shift_id = ? AND account_id = ? AND payment_method = 'cash'`)
    .get(shiftId, accountId) as { total: number };

  const shiftRefunds = db
    .prepare(
      `SELECT COALESCE(SUM(r.total_refund), 0) AS total
       FROM returns r
       JOIN sales s ON s.id = r.sale_id
       WHERE s.shift_id = ? AND r.account_id = ? AND r.refund_method = 'cash'`,
    )
    .get(shiftId, accountId) as { total: number };

  const expectedCash = calculateShiftExpectedCash({
    openingCash: Number(shift.opening_cash),
    cashSales,
    cashRefunds: Number(shiftRefunds.total || 0),
    cashDeposits: deposits,
    cashWithdrawals: withdrawals,
    cashExpenses: Number(shiftExpenses.total || 0),
  });
  const diff = roundEgp(actualCash - expectedCash);

  if (Math.abs(diff) > 0.01 && !discrepancyReason) {
    res.status(400).json({
      error: 'Discrepancy reason is required when counted cash differs from expected balance',
      expectedCash,
      difference: diff,
    });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE cash_shifts SET status = 'closed', expected_cash = ?, actual_cash = ?, cash_difference = ?, discrepancy_reason = ?, closed_at = ?
     WHERE id = ? AND account_id = ?`,
  ).run(expectedCash, actualCash, diff, discrepancyReason, now, shiftId, accountId);

  writeAuditLog({
    accountId,
    userId: req.authUser!.id,
    userName: req.authUser!.name,
    action: 'shift.close',
    entityType: 'cash_shift',
    entityId: shiftId,
    details: { expectedCash, actualCash, cashDifference: diff, discrepancyReason },
  });

  res.json({ shift: db.prepare(`SELECT * FROM cash_shifts WHERE id = ?`).get(shiftId) });
});

// ---------------------------------------------------------------------------
// SALES, CHECKOUT & OFFLINE SYNC
// ---------------------------------------------------------------------------

function executeSaleTransaction(params: {
  accountId: string;
  accountCode: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  actorPermissions: string[];
  actorMaxDiscount: number;
  body: Record<string, unknown>;
  isOfflineSync: boolean;
}) {
  const { accountId, accountCode } = params;
  const b = params.body;
  const clientTxId = b.clientTxId ? String(b.clientTxId).trim() : `tx-${crypto.randomUUID()}`;

  const existing = db
    .prepare(`SELECT * FROM sales WHERE account_id = ? AND client_tx_id = ?`)
    .get(accountId, clientTxId) as Record<string, unknown> | undefined;
  if (existing) {
    const items = db.prepare(`SELECT * FROM sale_items WHERE sale_id = ?`).all(String(existing.id));
    const saleObj: Record<string, unknown> = { ...existing, items };
    return { duplicate: true, sale: saleObj, customer: null };
  }

  const rawItems = Array.isArray(b.items) ? (b.items as Array<Record<string, unknown>>) : [];
  if (rawItems.length === 0) {
    throw new Error('EMPTY_CART');
  }

  const stockPolicy = getSetting<{ allowNegativeStock?: boolean }>('stockPolicy', { allowNegativeStock: false }, accountId);
  const businessSettings = getEffectiveBusinessSettings(accountId);
  const defaults = getDefaultBranchAndRegister(accountId);

  const cartDiscountType: DiscountType = b.cartDiscountType === 'percent' ? 'percent' : 'fixed';
  const cartDiscountValue = Math.max(0, Number(b.cartDiscountValue || 0));

  const loadedLines: Array<{
    product: Record<string, unknown>;
    quantity: number;
    unitPrice: number;
    unitCost: number;
    discountType: DiscountType;
    discountValue: number;
    taxRate: number;
    taxInclusive: boolean;
  }> = [];

  for (const item of rawItems) {
    const prod = db
      .prepare(`SELECT * FROM products WHERE id = ? AND account_id = ? AND is_archived = 0`)
      .get(String(item.productId), accountId) as Record<string, unknown> | undefined;
    if (!prod) {
      throw new Error(`PRODUCT_NOT_FOUND:${String(item.productId)}`);
    }
    const qty = Math.max(0.01, Number(item.quantity || 1));
    if (!stockPolicy.allowNegativeStock && Number(prod.stock_qty) < qty && !params.isOfflineSync) {
      throw new Error(`INSUFFICIENT_STOCK:${String(prod.name_ar)} (${String(prod.stock_qty)})`);
    }

    loadedLines.push({
      product: prod,
      quantity: qty,
      unitPrice: Number(item.manualPrice !== undefined ? item.manualPrice : prod.selling_price),
      unitCost: Number(prod.purchase_cost || 0),
      discountType: item.discountType === 'percent' ? 'percent' : 'fixed',
      discountValue: Math.max(0, Number(item.discountValue || 0)),
      taxRate: Number(prod.tax_rate || 0),
      taxInclusive: Boolean(businessSettings.taxInclusive ?? true),
    });
  }

  const totals = calculateCartTotals(
    loadedLines.map((l) => ({
      productId: String(l.product.id),
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      unitCost: l.unitCost,
      discountType: l.discountType,
      discountValue: l.discountValue,
      taxRate: l.taxRate,
      taxInclusive: l.taxInclusive,
    })),
    cartDiscountType,
    cartDiscountValue,
  );

  const effectiveDiscountPct = totals.grossSubtotal > 0 ? (totals.totalDiscount / totals.grossSubtotal) * 100 : 0;
  const discountCheck = canApplyDiscountPercent(
    {
      id: params.actorId,
      role: params.actorRole,
      permissions: params.actorPermissions,
      maxDiscountPercent: params.actorMaxDiscount,
      isActive: true,
    },
    effectiveDiscountPct,
  );
  if (!discountCheck.allowed && !b.supervisorOverrideApproved) {
    throw new Error('DISCOUNT_LIMIT_EXCEEDED');
  }

  const payments = Array.isArray(b.payments) ? (b.payments as Array<{ method: string; amount: number; reference?: string }>) : [];
  const paySummary = calculatePaymentsAndChange(totals.grandTotal, payments);
  const customerId = b.customerId ? String(b.customerId) : null;
  const hasCreditPayment = payments.some((p) => p.method === 'credit' && Number(p.amount) > 0);
  const coinsPaidEgp = roundEgp(
    payments.filter((p) => p.method === 'coins').reduce((s, p) => s + Math.max(0, Number(p.amount || 0)), 0),
  );
  if (hasCreditPayment && !customerId) {
    throw new Error('CUSTOMER_REQUIRED_FOR_CREDIT');
  }
  if (coinsPaidEgp > 0 && !customerId) {
    throw new Error('CUSTOMER_REQUIRED_FOR_COINS');
  }
  if (!paySummary.isFullyPaid && !customerId) {
    throw new Error('INSUFFICIENT_PAYMENT');
  }

  const saleId = `sale-${crypto.randomUUID().slice(0, 8)}`;
  const invPrefix = accountCode.replace(/^ACC-/, '').slice(0, 3) || 'SV';
  const invoiceNumber = `${invPrefix}-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${String(Math.floor(1000 + Math.random() * 9000))}`;
  const now = new Date().toISOString();
  const branchId = String(b.branchId || defaults.branchId);
  const registerId = String(b.registerId || defaults.registerId);
  const shiftId = b.shiftId ? String(b.shiftId) : null;

  return withTransaction(() => {
    let coinsRedeemed = 0;
    let coinsEarned = 0;

    if (customerId) {
      const custRow = db
        .prepare(`SELECT id, full_name, code, preferred_payment_method, loyalty_points FROM customers WHERE id = ? AND account_id = ?`)
        .get(customerId, accountId) as
        | { id: string; full_name: string; code: string; preferred_payment_method: string; loyalty_points: number }
        | undefined;
      if (!custRow) {
        throw new Error('CUSTOMER_NOT_FOUND');
      }
      if (coinsPaidEgp > 0) {
        coinsRedeemed = egpToCoinsRequired(coinsPaidEgp, businessSettings.coinsPerOneEgp);
        if (Number(custRow.loyalty_points) < coinsRedeemed) {
          throw new Error(`INSUFFICIENT_COINS:${Number(custRow.loyalty_points)}:${coinsRedeemed}`);
        }
      }
    }

    db.prepare(
      `INSERT INTO sales (
        id, account_id, invoice_number, client_tx_id, branch_id, register_id, shift_id, cashier_id, customer_id,
        status, subtotal, discount_amount, tax_amount, total_amount, cost_total, paid_amount, change_due,
        payment_methods_json, notes, is_offline_synced, is_demo, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    ).run(
      saleId,
      accountId,
      invoiceNumber,
      clientTxId,
      branchId,
      registerId,
      shiftId,
      params.actorId,
      customerId,
      totals.grossSubtotal,
      totals.totalDiscount,
      totals.taxTotal,
      totals.grandTotal,
      totals.costTotal,
      paySummary.totalPaid,
      paySummary.changeDue,
      JSON.stringify(payments),
      String(b.notes || ''),
      params.isOfflineSync ? 1 : 0,
      now,
    );

    const siStmt = db.prepare(
      `INSERT INTO sale_items (id, sale_id, product_id, product_name_ar, product_name_en, sku, barcode, quantity, returned_qty, unit_price, unit_cost, discount_amount, tax_amount, line_total)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
    );
    const invStmt = db.prepare(
      `INSERT INTO inventory_movements (id, account_id, product_id, warehouse_id, branch_id, change_qty, previous_qty, new_qty, reason, source_type, source_id, user_id, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pos_sale', 'sale', ?, ?, ?, ?)`,
    );

    loadedLines.forEach((line, idx) => {
      const calc = totals.lines[idx];
      const pid = String(line.product.id);
      siStmt.run(
        crypto.randomUUID(),
        saleId,
        pid,
        String(line.product.name_ar),
        String(line.product.name_en),
        String(line.product.sku),
        String(line.product.barcode),
        calc.quantity,
        calc.unitPrice,
        calc.unitCost,
        calc.discountAmount,
        calc.taxAmount,
        calc.lineTotal,
      );

      const prevStock = Number(line.product.stock_qty);
      const newStock = roundEgp(prevStock - calc.quantity);
      db.prepare(`UPDATE products SET stock_qty = ?, updated_at = ? WHERE id = ? AND account_id = ?`).run(
        newStock,
        now,
        pid,
        accountId,
      );
      invStmt.run(
        crypto.randomUUID(),
        accountId,
        pid,
        defaults.warehouseId,
        branchId,
        -calc.quantity,
        prevStock,
        newStock,
        saleId,
        params.actorId,
        `Invoice ${invoiceNumber}`,
        now,
      );
    });

    let updatedCustomer: Record<string, unknown> | undefined;
    if (customerId) {
      const creditUsed = payments
        .filter((p) => p.method === 'credit')
        .reduce((s, p) => s + Number(p.amount || 0), 0);
      const unpaidDelta = roundEgp(creditUsed + paySummary.remainingDue);
      const eligibleEgpForCoins = Math.max(0, roundEgp(totals.grandTotal - coinsPaidEgp));
      coinsEarned = calculateCoinsEarned(eligibleEgpForCoins, businessSettings.coinsEarnedPerEgp);
      const netCoinsDelta = coinsEarned - coinsRedeemed;

      db.prepare(
        `UPDATE customers SET loyalty_points = loyalty_points + ?, account_balance = account_balance + ? WHERE id = ? AND account_id = ?`,
      ).run(netCoinsDelta, unpaidDelta, customerId, accountId);

      if (coinsRedeemed > 0) {
        db.prepare(
          `INSERT INTO loyalty_transactions (id, account_id, customer_id, sale_id, points_delta, reason, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          accountId,
          customerId,
          saleId,
          -coinsRedeemed,
          `استبدال كازيونات — فاتورة ${invoiceNumber}`,
          now,
        );
      }
      if (coinsEarned > 0) {
        db.prepare(
          `INSERT INTO loyalty_transactions (id, account_id, customer_id, sale_id, points_delta, reason, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          accountId,
          customerId,
          saleId,
          coinsEarned,
          `مكافأة شراء — فاتورة ${invoiceNumber}`,
          now,
        );
      }
      updatedCustomer = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(customerId) as Record<string, unknown> | undefined;
    }

    writeAuditLog({
      accountId,
      userId: params.actorId,
      userName: params.actorName,
      action: 'sale.create',
      entityType: 'sale',
      entityId: saleId,
      details: { invoiceNumber, total: totals.grandTotal, coinsEarned, coinsRedeemed, isOfflineSync: params.isOfflineSync },
    });

    const saleRow = db
      .prepare(
        `SELECT s.*, u.name AS cashier_name, c.full_name AS customer_name, c.code AS customer_code,
                c.preferred_payment_method AS customer_preferred_payment_method, c.loyalty_points AS customer_loyalty_points
         FROM sales s
         LEFT JOIN users u ON u.id = s.cashier_id
         LEFT JOIN customers c ON c.id = s.customer_id
         WHERE s.id = ?`,
      )
      .get(saleId) as Record<string, unknown>;
    const saleItems = db.prepare(`SELECT * FROM sale_items WHERE sale_id = ?`).all(saleId);
    const saleObj: Record<string, unknown> = {
      ...saleRow,
      payment_methods: payments,
      coins_earned: coinsEarned,
      coins_redeemed: coinsRedeemed,
      items: saleItems,
    };
    return { duplicate: false, sale: saleObj, customer: updatedCustomer ?? null };
  });
}

app.get('/api/sales', requireAuth, requirePermission('sales.view'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const q = String(req.query.q || '').trim().toLowerCase();
  const rows = q
    ? db
        .prepare(
          `SELECT s.*, u.name AS cashier_name, c.full_name AS customer_name, c.code AS customer_code,
                  c.preferred_payment_method AS customer_preferred_payment_method, c.loyalty_points AS customer_loyalty_points
           FROM sales s
           LEFT JOIN users u ON u.id = s.cashier_id
           LEFT JOIN customers c ON c.id = s.customer_id
           WHERE s.account_id = ? AND (lower(s.invoice_number) LIKE ? OR lower(c.full_name) LIKE ? OR c.phone LIKE ? OR lower(c.code) LIKE ?)
           ORDER BY s.created_at DESC LIMIT 100`,
        )
        .all(accountId, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
    : db
        .prepare(
          `SELECT s.*, u.name AS cashier_name, c.full_name AS customer_name, c.code AS customer_code,
                  c.preferred_payment_method AS customer_preferred_payment_method, c.loyalty_points AS customer_loyalty_points
           FROM sales s
           LEFT JOIN users u ON u.id = s.cashier_id
           LEFT JOIN customers c ON c.id = s.customer_id
           WHERE s.account_id = ?
           ORDER BY s.created_at DESC LIMIT 100`,
        )
        .all(accountId);

  const itemStmt = db.prepare(`SELECT * FROM sale_items WHERE sale_id = ?`);
  const sales = (rows as Array<Record<string, unknown>>).map((s) => ({
    ...s,
    payment_methods: JSON.parse(String(s.payment_methods_json || '[]')),
    items: itemStmt.all(String(s.id)),
  }));
  res.json({ sales });
});

app.post('/api/sales/:id/attach-customer', requireAuth, requirePermission('sales.create'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const saleId = String(req.params.id);
  const b = req.body || {};

  try {
    const result = withTransaction(() => {
      const sale = db
        .prepare(`SELECT * FROM sales WHERE id = ? AND account_id = ?`)
        .get(saleId, accountId) as Record<string, unknown> | undefined;
      if (!sale) {
        return { status: 404 as const, body: { error: 'Sale not found' } };
      }
      if (sale.customer_id) {
        return { status: 409 as const, body: { error: 'Sale is already linked to a customer' } };
      }

      let customerId = b.customerId ? String(b.customerId).trim() : '';
      const now = new Date().toISOString();

      if (!customerId) {
        const fullName = String(b.fullName || '').trim();
        const phone = String(b.phone || '').trim();
        const preferredPaymentMethod = normalizePaymentMethod(b.preferredPaymentMethod);
        if (!fullName || !phone) {
          return { status: 400 as const, body: { error: 'Customer full name and phone are required' } };
        }

        const existingByPhone = db
          .prepare(`SELECT * FROM customers WHERE account_id = ? AND phone = ? LIMIT 1`)
          .get(accountId, phone);
        if (existingByPhone) {
          return {
            status: 409 as const,
            body: {
              error: 'Phone number already has a customer code',
              existingCustomer: existingByPhone,
            },
          };
        }

        customerId = `cust-${crypto.randomUUID().slice(0, 8)}`;
        const code = generateUniqueCustomerCode(accountId, b.code ? String(b.code) : undefined);
        db.prepare(
          `INSERT INTO customers (id, account_id, code, full_name, phone, email, address, customer_group, preferred_payment_method, discount_percent, loyalty_points, account_balance, credit_limit, notes, is_demo, created_at)
           VALUES (?, ?, ?, ?, ?, '', '', 'retail', ?, 0, 0, 0, 0, ?, 0, ?)`,
        ).run(customerId, accountId, code, fullName, phone, preferredPaymentMethod, 'تسجيل بعد الدفع من الإيصال', now);
      }

      const cust = db
        .prepare(`SELECT * FROM customers WHERE id = ? AND account_id = ?`)
        .get(customerId, accountId) as Record<string, unknown> | undefined;
      if (!cust) {
        return { status: 404 as const, body: { error: 'Customer not found' } };
      }

      const businessSettings = getEffectiveBusinessSettings(accountId);
      const coinsEarned = calculateCoinsEarned(Number(sale.total_amount || 0), businessSettings.coinsEarnedPerEgp);

      db.prepare(`UPDATE sales SET customer_id = ? WHERE id = ? AND account_id = ? AND customer_id IS NULL`).run(
        customerId,
        saleId,
        accountId,
      );
      if (coinsEarned > 0) {
        db.prepare(`UPDATE customers SET loyalty_points = loyalty_points + ? WHERE id = ? AND account_id = ?`).run(
          coinsEarned,
          customerId,
          accountId,
        );
        db.prepare(
          `INSERT INTO loyalty_transactions (id, account_id, customer_id, sale_id, points_delta, reason, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          accountId,
          customerId,
          saleId,
          coinsEarned,
          `مكافأة تسجيل بعد الدفع — فاتورة ${String(sale.invoice_number)}`,
          now,
        );
      }

      writeAuditLog({
        accountId,
        userId: req.authUser!.id,
        userName: req.authUser!.name,
        action: 'sale.attach_customer',
        entityType: 'sale',
        entityId: saleId,
        details: { customerId, coinsEarned },
      });

      const updatedCustomer = db.prepare(`SELECT * FROM customers WHERE id = ?`).get(customerId);
      const updatedSaleRow = db
        .prepare(
          `SELECT s.*, u.name AS cashier_name, c.full_name AS customer_name, c.code AS customer_code,
                  c.preferred_payment_method AS customer_preferred_payment_method, c.loyalty_points AS customer_loyalty_points
           FROM sales s
           LEFT JOIN users u ON u.id = s.cashier_id
           LEFT JOIN customers c ON c.id = s.customer_id
           WHERE s.id = ?`,
        )
        .get(saleId) as Record<string, unknown>;
      const items = db.prepare(`SELECT * FROM sale_items WHERE sale_id = ?`).all(saleId);
      const updatedSale = {
        ...updatedSaleRow,
        payment_methods: JSON.parse(String(updatedSaleRow.payment_methods_json || '[]')),
        coins_earned: coinsEarned,
        coins_redeemed: 0,
        items,
      };

      return { status: 200 as const, body: { sale: updatedSale, customer: updatedCustomer, coinsEarned } };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to attach customer' });
  }
});

app.post('/api/sales', requireAuth, requirePermission('sales.create'), (req, res) => {
  try {
    const result = executeSaleTransaction({
      accountId: req.authUser!.accountId,
      accountCode: req.authUser!.accountCode,
      actorId: req.authUser!.id,
      actorName: req.authUser!.name,
      actorRole: req.authUser!.role,
      actorPermissions: req.authUser!.permissions,
      actorMaxDiscount: req.authUser!.maxDiscountPercent,
      body: req.body || {},
      isOfflineSync: false,
    });
    res.status(result.duplicate ? 200 : 201).json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Checkout failed';
    res.status(400).json({ error: msg });
  }
});

app.post('/api/sales/sync-batch', requireAuth, requirePermission('sales.create'), (req, res) => {
  const records = Array.isArray(req.body?.records) ? (req.body.records as Array<Record<string, unknown>>) : [];
  const results = records.map((rec) => {
    const clientTxId = String(rec.clientTxId || '');
    try {
      const outcome = executeSaleTransaction({
        accountId: req.authUser!.accountId,
        accountCode: req.authUser!.accountCode,
        actorId: req.authUser!.id,
        actorName: req.authUser!.name,
        actorRole: req.authUser!.role,
        actorPermissions: req.authUser!.permissions,
        actorMaxDiscount: req.authUser!.maxDiscountPercent,
        body: { ...rec, clientTxId },
        isOfflineSync: true,
      });
      return { clientTxId, ok: true, duplicate: outcome.duplicate, invoiceNumber: outcome.sale.invoice_number };
    } catch (err) {
      return { clientTxId, ok: false, error: err instanceof Error ? err.message : 'Sync failed' };
    }
  });
  res.json({ results });
});

// ---------------------------------------------------------------------------
// RETURNS, REFUNDS & EXCHANGES
// ---------------------------------------------------------------------------

app.get('/api/returns', requireAuth, requirePermission('sales.view'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const returns = db
    .prepare(
      `SELECT r.*, s.invoice_number, u.name AS processed_by_name
       FROM returns r
       JOIN sales s ON s.id = r.sale_id
       LEFT JOIN users u ON u.id = r.user_id
       WHERE r.account_id = ?
       ORDER BY r.created_at DESC LIMIT 100`,
    )
    .all(accountId) as Array<Record<string, unknown>>;

  const itemStmt = db.prepare(
    `SELECT ri.*, p.name_ar, p.name_en, p.sku
     FROM return_items ri
     JOIN products p ON p.id = ri.product_id
     WHERE ri.return_id = ?`,
  );

  res.json({ returns: returns.map((r) => ({ ...r, items: itemStmt.all(String(r.id)) })) });
});

app.post('/api/returns', requireAuth, requirePermission('sales.refund'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const defaults = getDefaultBranchAndRegister(accountId);
  const b = req.body || {};
  const saleId = String(b.saleId || '');
  const reason = String(b.reason || '').trim();
  const refundMethod = String(b.refundMethod || 'cash');
  const requestedItems = Array.isArray(b.items) ? (b.items as Array<Record<string, unknown>>) : [];

  if (!saleId || !reason || requestedItems.length === 0) {
    res.status(400).json({ error: 'Sale ID, return reason, and items are required' });
    return;
  }

  try {
    const createdReturn = withTransaction(() => {
      const sale = db
        .prepare(`SELECT * FROM sales WHERE id = ? AND account_id = ?`)
        .get(saleId, accountId) as Record<string, unknown> | undefined;
      if (!sale) throw new Error('Sale not found');

      const returnId = `ret-${crypto.randomUUID().slice(0, 8)}`;
      const returnNumber = `RET-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${String(Math.floor(100 + Math.random() * 900))}`;
      const now = new Date().toISOString();
      let totalRefund = 0;

      const returnLines: Array<{
        saleItemId: string;
        productId: string;
        quantity: number;
        condition: 'resellable' | 'damaged';
        shouldRestock: boolean;
        refundAmount: number;
      }> = [];

      for (const reqItem of requestedItems) {
        const saleItemId = String(reqItem.saleItemId || '');
        const qty = Number(reqItem.quantity || 0);
        const condition = reqItem.condition === 'damaged' ? 'damaged' : 'resellable';
        const si = db.prepare(`SELECT * FROM sale_items WHERE id = ? AND sale_id = ?`).get(saleItemId, saleId) as
          | Record<string, unknown>
          | undefined;
        if (!si) throw new Error('Sale line item not found');

        const calc = calculateReturnItem({
          soldQty: Number(si.quantity),
          alreadyReturnedQty: Number(si.returned_qty || 0),
          requestedReturnQty: qty,
          lineTotal: Number(si.line_total),
          condition,
        });
        if (!calc.valid) throw new Error(calc.error || 'Invalid return quantity');

        totalRefund = roundEgp(totalRefund + calc.refundAmount);
        returnLines.push({
          saleItemId,
          productId: String(si.product_id),
          quantity: qty,
          condition,
          shouldRestock: calc.shouldRestock,
          refundAmount: calc.refundAmount,
        });
      }

      db.prepare(
        `INSERT INTO returns (id, account_id, return_number, sale_id, user_id, approved_by, refund_method, total_refund, reason, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(returnId, accountId, returnNumber, saleId, req.authUser!.id, req.authUser!.id, refundMethod, totalRefund, reason, String(b.notes || ''), now);

      for (const line of returnLines) {
        db.prepare(
          `INSERT INTO return_items (id, return_id, sale_item_id, product_id, quantity, condition, restocked, refund_amount)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          returnId,
          line.saleItemId,
          line.productId,
          line.quantity,
          line.condition,
          line.shouldRestock ? 1 : 0,
          line.refundAmount,
        );

        db.prepare(`UPDATE sale_items SET returned_qty = returned_qty + ? WHERE id = ?`).run(
          line.quantity,
          line.saleItemId,
        );

        if (line.shouldRestock) {
          const prod = db.prepare(`SELECT stock_qty FROM products WHERE id = ? AND account_id = ?`).get(line.productId, accountId) as {
            stock_qty: number;
          };
          const prevQty = Number(prod.stock_qty);
          const newQty = roundEgp(prevQty + line.quantity);
          db.prepare(`UPDATE products SET stock_qty = ?, updated_at = ? WHERE id = ? AND account_id = ?`).run(
            newQty,
            now,
            line.productId,
            accountId,
          );
          db.prepare(
            `INSERT INTO inventory_movements (id, account_id, product_id, warehouse_id, branch_id, change_qty, previous_qty, new_qty, reason, source_type, source_id, user_id, notes, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'customer_return_resellable', 'return', ?, ?, ?, ?)`,
          ).run(
            crypto.randomUUID(),
            accountId,
            line.productId,
            defaults.warehouseId,
            String(sale.branch_id),
            line.quantity,
            prevQty,
            newQty,
            returnId,
            req.authUser!.id,
            `Return ${returnNumber} (resellable)`,
            now,
          );
        } else {
          const prod = db.prepare(`SELECT stock_qty FROM products WHERE id = ? AND account_id = ?`).get(line.productId, accountId) as {
            stock_qty: number;
          };
          db.prepare(
            `INSERT INTO inventory_movements (id, account_id, product_id, warehouse_id, branch_id, change_qty, previous_qty, new_qty, reason, source_type, source_id, user_id, notes, created_at)
             VALUES (?, ?, ?, ?, ?, 0, ?, ?, 'customer_return_damaged', 'return', ?, ?, ?, ?)`,
          ).run(
            crypto.randomUUID(),
            accountId,
            line.productId,
            defaults.warehouseId,
            String(sale.branch_id),
            Number(prod.stock_qty),
            Number(prod.stock_qty),
            returnId,
            req.authUser!.id,
            `Return ${returnNumber} (damaged - not restocked)`,
            now,
          );
        }
      }

      const remainingUnreturned = db
        .prepare(`SELECT SUM(quantity - returned_qty) AS rem FROM sale_items WHERE sale_id = ?`)
        .get(saleId) as { rem: number };
      const nextSaleStatus = Number(remainingUnreturned.rem || 0) <= 0 ? 'returned' : 'partially_returned';
      db.prepare(`UPDATE sales SET status = ? WHERE id = ? AND account_id = ?`).run(nextSaleStatus, saleId, accountId);

      writeAuditLog({
        accountId,
        userId: req.authUser!.id,
        userName: req.authUser!.name,
        action: 'sale.return',
        entityType: 'return',
        entityId: returnId,
        details: { returnNumber, saleId, totalRefund, reason },
      });

      return db.prepare(`SELECT * FROM returns WHERE id = ?`).get(returnId);
    });

    res.status(201).json({ returnRecord: createdReturn });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Return failed' });
  }
});

// ---------------------------------------------------------------------------
// EXPENSES
// ---------------------------------------------------------------------------

app.get('/api/expenses', requireAuth, requirePermission('expenses.manage'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const expenses = db
    .prepare(
      `SELECT e.*, u.name AS recorded_by_name
       FROM expenses e
       LEFT JOIN users u ON u.id = e.user_id
       WHERE e.account_id = ?
       ORDER BY e.created_at DESC LIMIT 200`,
    )
    .all(accountId);
  res.json({ expenses });
});

app.post('/api/expenses', requireAuth, requirePermission('expenses.manage'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const b = req.body || {};
  const category = String(b.category || '').trim();
  const amount = roundEgp(Number(b.amount || 0));
  const description = String(b.description || '').trim();
  const paymentMethod = String(b.paymentMethod || 'cash');
  const expenseDate = String(b.expenseDate || new Date().toISOString().slice(0, 10));

  if (!category || amount <= 0 || !description) {
    res.status(400).json({ error: 'Category, positive amount, and description are required' });
    return;
  }
  const id = `exp-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO expenses (id, account_id, category, amount, expense_date, payment_method, description, user_id, status, shift_id, is_demo, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, 0, ?)`,
  ).run(id, accountId, category, amount, expenseDate, paymentMethod, description, req.authUser!.id, b.shiftId || null, now);

  writeAuditLog({
    accountId,
    userId: req.authUser!.id,
    userName: req.authUser!.name,
    action: 'expense.create',
    entityType: 'expense',
    entityId: id,
    details: { category, amount, paymentMethod },
  });

  res.status(201).json({ expense: db.prepare(`SELECT * FROM expenses WHERE id = ?`).get(id) });
});

// ---------------------------------------------------------------------------
// JOB POSITIONS (JOB IDs), EMPLOYEES, ROLES & PERMISSIONS
// ---------------------------------------------------------------------------

app.get('/api/jobs', requireAuth, requirePermission('employees.manage'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const rows = db
    .prepare(
      `SELECT jr.*,
              (SELECT COUNT(*) FROM users u WHERE u.account_id = jr.account_id AND (u.job_id = jr.id OR upper(u.job_code) = upper(jr.job_code))) AS staff_count
       FROM job_roles jr
       WHERE jr.account_id = ?
       ORDER BY jr.created_at ASC`,
    )
    .all(accountId) as Array<Record<string, unknown>>;

  res.json({
    jobs: rows.map((j) => ({
      id: String(j.id),
      accountId: String(j.account_id),
      jobCode: String(j.job_code),
      titleAr: String(j.title_ar),
      titleEn: String(j.title_en),
      baseRole: String(j.base_role) as UserRole,
      permissions: JSON.parse(String(j.permissions_json || '[]')),
      maxDiscountPercent: Number(j.max_discount_percent ?? 0),
      isActive: Number(j.is_active) === 1,
      staffCount: Number(j.staff_count ?? 0),
      createdAt: String(j.created_at),
    })),
  });
});

app.post('/api/jobs', requireAuth, requirePermission('employees.manage'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const b = req.body || {};
  const titleAr = String(b.titleAr || '').trim();
  const titleEn = String(b.titleEn || titleAr).trim();
  const baseRole = String(b.baseRole || 'cashier') as UserRole;
  const rawCode = normalizeJobCode(String(b.jobCode || ''));

  if (!titleAr || !rawCode) {
    res.status(400).json({ error: 'Job title and Job ID code are required' });
    return;
  }
  if (!['owner', 'supervisor', 'cashier'].includes(baseRole)) {
    res.status(400).json({ error: 'Invalid base role for job position' });
    return;
  }
  if (baseRole === 'owner' && req.authUser!.role !== 'owner') {
    res.status(403).json({ error: 'Only an Account Manager can create owner-level job positions' });
    return;
  }

  const dup = db
    .prepare(`SELECT id FROM job_roles WHERE account_id = ? AND upper(job_code) = ?`)
    .get(accountId, rawCode);
  if (dup) {
    res.status(409).json({ error: `Job ID "${rawCode}" already exists in this account` });
    return;
  }

  const permissions = Array.isArray(b.permissions) ? b.permissions : DEFAULT_ROLE_PERMISSIONS[baseRole];
  const maxDiscountPercent = Math.min(100, Math.max(0, Number(b.maxDiscountPercent ?? (baseRole === 'owner' ? 100 : baseRole === 'supervisor' ? 25 : 10))));
  const id = `job-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO job_roles (id, account_id, job_code, title_ar, title_en, base_role, permissions_json, max_discount_percent, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
  ).run(id, accountId, rawCode, titleAr, titleEn, baseRole, JSON.stringify(permissions), maxDiscountPercent, now);

  writeAuditLog({
    accountId,
    userId: req.authUser!.id,
    userName: req.authUser!.name,
    action: 'job_role.create',
    entityType: 'job_role',
    entityId: id,
    details: { jobCode: rawCode, titleAr, baseRole },
  });

  res.status(201).json({
    job: {
      id,
      accountId,
      jobCode: rawCode,
      titleAr,
      titleEn,
      baseRole,
      permissions,
      maxDiscountPercent,
      isActive: true,
      staffCount: 0,
      createdAt: now,
    },
  });
});

app.put('/api/jobs/:id', requireAuth, requirePermission('employees.manage'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const id = String(req.params.id);
  const existing = db
    .prepare(`SELECT * FROM job_roles WHERE id = ? AND account_id = ?`)
    .get(id, accountId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Job position not found' });
    return;
  }

  const b = req.body || {};
  const nextJobCode = b.jobCode !== undefined ? normalizeJobCode(String(b.jobCode)) : String(existing.job_code);
  if (!nextJobCode) {
    res.status(400).json({ error: 'Job ID cannot be empty' });
    return;
  }
  const dup = db
    .prepare(`SELECT id FROM job_roles WHERE account_id = ? AND upper(job_code) = ? AND id != ?`)
    .get(accountId, nextJobCode, id);
  if (dup) {
    res.status(409).json({ error: `Job ID "${nextJobCode}" is already used by another position` });
    return;
  }

  const nextTitleAr = String(b.titleAr ?? existing.title_ar).trim() || String(existing.title_ar);
  const nextTitleEn = String(b.titleEn ?? existing.title_en).trim() || nextTitleAr;
  const nextBaseRole = (b.baseRole ? String(b.baseRole) : String(existing.base_role)) as UserRole;
  const nextPerms = Array.isArray(b.permissions) ? b.permissions : JSON.parse(String(existing.permissions_json || '[]'));
  const nextDiscount =
    b.maxDiscountPercent !== undefined
      ? Math.min(100, Math.max(0, Number(b.maxDiscountPercent)))
      : Number(existing.max_discount_percent ?? 0);
  const nextActive = b.isActive === undefined ? Number(existing.is_active) : b.isActive ? 1 : 0;

  withTransaction(() => {
    db.prepare(
      `UPDATE job_roles SET job_code = ?, title_ar = ?, title_en = ?, base_role = ?, permissions_json = ?, max_discount_percent = ?, is_active = ?
       WHERE id = ? AND account_id = ?`,
    ).run(nextJobCode, nextTitleAr, nextTitleEn, nextBaseRole, JSON.stringify(nextPerms), nextDiscount, nextActive, id, accountId);

    if (b.syncAssignedStaff !== false) {
      db.prepare(
        `UPDATE users SET job_title_ar = ?, job_title_en = ? WHERE account_id = ? AND job_id = ?`,
      ).run(nextTitleAr, nextTitleEn, accountId, id);
    }

    writeAuditLog({
      accountId,
      userId: req.authUser!.id,
      userName: req.authUser!.name,
      action: 'job_role.update',
      entityType: 'job_role',
      entityId: id,
      details: { jobCode: nextJobCode, titleAr: nextTitleAr, permissionsCount: nextPerms.length },
    });
  });

  res.json({
    job: {
      id,
      accountId,
      jobCode: nextJobCode,
      titleAr: nextTitleAr,
      titleEn: nextTitleEn,
      baseRole: nextBaseRole,
      permissions: nextPerms,
      maxDiscountPercent: nextDiscount,
      isActive: nextActive === 1,
    },
  });
});

app.delete('/api/jobs/:id', requireAuth, requirePermission('employees.manage'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const id = String(req.params.id);
  const existing = db
    .prepare(`SELECT * FROM job_roles WHERE id = ? AND account_id = ?`)
    .get(id, accountId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Job position not found' });
    return;
  }
  if (String(existing.base_role) === 'owner') {
    res.status(403).json({ error: 'Cannot delete the Account Manager job position' });
    return;
  }
  withTransaction(() => {
    db.prepare(`UPDATE users SET job_id = NULL WHERE account_id = ? AND job_id = ?`).run(accountId, id);
    db.prepare(`DELETE FROM job_roles WHERE id = ? AND account_id = ?`).run(id, accountId);
  });
  res.json({ ok: true });
});

app.get('/api/users', requireAuth, requirePermission('employees.manage'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const users = db
    .prepare(
      `SELECT id, account_id, name, email, phone, role, job_id, job_code, job_title_ar, job_title_en,
              permissions_json, max_discount_percent, branch_id, register_id, is_active, is_protected_owner, created_at
       FROM users WHERE account_id = ? ORDER BY created_at ASC`,
    )
    .all(accountId) as Array<Record<string, unknown>>;
  res.json({
    users: users.map((u) => ({
      ...u,
      accountId: String(u.account_id),
      jobId: u.job_id ? String(u.job_id) : null,
      jobCode: String(u.job_code || ''),
      jobTitleAr: String(u.job_title_ar || ''),
      jobTitleEn: String(u.job_title_en || ''),
      permissions: JSON.parse(String(u.permissions_json || '[]')),
      maxDiscountPercent: Number(u.max_discount_percent ?? 0),
      branchId: u.branch_id ? String(u.branch_id) : null,
      registerId: u.register_id ? String(u.register_id) : null,
      isActive: Number(u.is_active) === 1,
      isProtectedOwner: Number(u.is_protected_owner) === 1,
    })),
  });
});

app.post('/api/users', requireAuth, requirePermission('employees.manage'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const defaults = getDefaultBranchAndRegister(accountId);
  const b = req.body || {};
  const name = String(b.name || '').trim();
  const email = String(b.email || '').trim().toLowerCase();
  const password = String(b.password || '');
  let role = String(b.role || 'cashier') as UserRole;

  if (!name || !email || !email.includes('@') || password.length < 6) {
    res.status(400).json({ error: 'Name, valid email, and password (min 6 chars) are required' });
    return;
  }

  let jobId: string | null = b.jobId ? String(b.jobId).trim() : null;
  let jobRow: Record<string, unknown> | undefined;
  if (jobId) {
    jobRow = db.prepare(`SELECT * FROM job_roles WHERE id = ? AND account_id = ?`).get(jobId, accountId) as
      | Record<string, unknown>
      | undefined;
    if (!jobRow) {
      res.status(404).json({ error: 'Selected job position not found in this business account' });
      return;
    }
    if (!b.role) {
      role = String(jobRow.base_role) as UserRole;
    }
  }

  if (!['supervisor', 'cashier', 'owner'].includes(role)) {
    res.status(400).json({ error: 'Invalid staff role' });
    return;
  }
  if (role === 'owner' && req.authUser!.role !== 'owner') {
    res.status(403).json({ error: 'Only an Account Manager can create another owner' });
    return;
  }

  const dup = db.prepare(`SELECT id FROM users WHERE lower(email) = ?`).get(email);
  if (dup) {
    res.status(409).json({ error: 'Email already exists' });
    return;
  }

  const fallbackPrefix = req.authUser!.accountCode.replace(/^ACC-/, '').slice(0, 4) || 'SV';
  const generatedJobCode = normalizeJobCode(
    String(
      b.jobCode ||
        (jobRow
          ? `${String(jobRow.job_code)}-${Math.floor(10 + Math.random() * 89)}`
          : `JOB-${fallbackPrefix}-${role === 'supervisor' ? 'SUP' : role === 'owner' ? 'MGR' : 'CSH'}-${Math.floor(10 + Math.random() * 89)}`),
    ),
  );

  if (generatedJobCode) {
    const dupJobCode = db
      .prepare(`SELECT id FROM users WHERE account_id = ? AND upper(job_code) = ?`)
      .get(accountId, generatedJobCode);
    if (dupJobCode) {
      res.status(409).json({ error: `Job ID "${generatedJobCode}" is already assigned to another employee` });
      return;
    }
  }

  const jobTitleAr =
    String(b.jobTitleAr || (jobRow ? String(jobRow.title_ar) : '')).trim() ||
    (role === 'owner' ? 'مدير الحساب' : role === 'supervisor' ? 'مشرف فرع' : 'كاشير مبيعات');
  const jobTitleEn =
    String(b.jobTitleEn || (jobRow ? String(jobRow.title_en) : '')).trim() ||
    (role === 'owner' ? 'Account Manager' : role === 'supervisor' ? 'Branch Supervisor' : 'POS Cashier');

  const permissions = Array.isArray(b.permissions)
    ? b.permissions
    : jobRow
      ? JSON.parse(String(jobRow.permissions_json || '[]'))
      : DEFAULT_ROLE_PERMISSIONS[role];
  const maxDiscountPercent = Math.min(
    100,
    Math.max(0, Number(b.maxDiscountPercent ?? (jobRow ? jobRow.max_discount_percent : role === 'supervisor' ? 25 : 10))),
  );
  const id = `usr-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO users (id, account_id, name, email, phone, password_hash, role, job_id, job_code, job_title_ar, job_title_en, permissions_json, max_discount_percent, branch_id, register_id, is_active, is_protected_owner, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)`,
  ).run(
    id,
    accountId,
    name,
    email,
    String(b.phone || ''),
    hashPassword(password),
    role,
    jobId,
    generatedJobCode,
    jobTitleAr,
    jobTitleEn,
    JSON.stringify(permissions),
    maxDiscountPercent,
    b.branchId || defaults.branchId,
    b.registerId || defaults.registerId,
    now,
  );

  writeAuditLog({
    accountId,
    userId: req.authUser!.id,
    userName: req.authUser!.name,
    action: 'user.create',
    entityType: 'user',
    entityId: id,
    details: { name, email, role, jobCode: generatedJobCode, jobTitleAr, permissionsCount: permissions.length },
  });

  res.status(201).json({ user: loadUserById(id) });
});

app.put('/api/users/:id', requireAuth, requirePermission('employees.manage'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const id = String(req.params.id);
  const existing = db
    .prepare(`SELECT * FROM users WHERE id = ? AND account_id = ?`)
    .get(id, accountId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'User not found in this business account' });
    return;
  }

  const b = req.body || {};
  if (Number(existing.is_protected_owner) === 1) {
    if (b.isActive === false || (b.role && b.role !== 'owner')) {
      res.status(403).json({ error: 'Initial protected Account Manager cannot be deactivated or downgraded' });
      return;
    }
  }

  if (b.role === 'owner' && req.authUser!.role !== 'owner' && String(existing.role) !== 'owner') {
    res.status(403).json({ error: 'Only an Account Manager can promote a user to owner' });
    return;
  }

  const nextJobCode =
    b.jobCode !== undefined ? normalizeJobCode(String(b.jobCode)) : String(existing.job_code || '');
  if (nextJobCode) {
    const dupJob = db
      .prepare(`SELECT id FROM users WHERE account_id = ? AND upper(job_code) = ? AND id != ?`)
      .get(accountId, nextJobCode, id);
    if (dupJob) {
      res.status(409).json({ error: `Job ID "${nextJobCode}" is already assigned to another employee` });
      return;
    }
  }

  let nextJobId = b.jobId !== undefined ? (b.jobId ? String(b.jobId) : null) : (existing.job_id ? String(existing.job_id) : null);
  if (nextJobId) {
    const jobCheck = db.prepare(`SELECT id FROM job_roles WHERE id = ? AND account_id = ?`).get(nextJobId, accountId);
    if (!jobCheck) {
      nextJobId = null;
    }
  }

  const permissions = Array.isArray(b.permissions)
    ? JSON.stringify(b.permissions)
    : String(existing.permissions_json);
  const nextActive = b.isActive === undefined ? Number(existing.is_active) : b.isActive ? 1 : 0;
  const nextRole = b.role ? String(b.role) : String(existing.role);
  const nextDiscount =
    b.maxDiscountPercent !== undefined
      ? Math.min(100, Math.max(0, Number(b.maxDiscountPercent)))
      : Number(existing.max_discount_percent);
  const nextTitleAr = b.jobTitleAr !== undefined ? String(b.jobTitleAr).trim() : String(existing.job_title_ar || '');
  const nextTitleEn = b.jobTitleEn !== undefined ? String(b.jobTitleEn).trim() : String(existing.job_title_en || '');

  db.prepare(
    `UPDATE users SET name = ?, phone = ?, role = ?, job_id = ?, job_code = ?, job_title_ar = ?, job_title_en = ?,
                      permissions_json = ?, max_discount_percent = ?, branch_id = ?, register_id = ?, is_active = ?
     WHERE id = ? AND account_id = ?`,
  ).run(
    String(b.name ?? existing.name),
    String(b.phone ?? existing.phone),
    nextRole,
    nextJobId,
    nextJobCode,
    nextTitleAr,
    nextTitleEn,
    permissions,
    nextDiscount,
    b.branchId !== undefined ? b.branchId : existing.branch_id,
    b.registerId !== undefined ? b.registerId : existing.register_id,
    nextActive,
    id,
    accountId,
  );

  if (b.password && String(b.password).length >= 6) {
    db.prepare(`UPDATE users SET password_hash = ? WHERE id = ? AND account_id = ?`).run(
      hashPassword(String(b.password)),
      id,
      accountId,
    );
  }

  writeAuditLog({
    accountId,
    userId: req.authUser!.id,
    userName: req.authUser!.name,
    action: 'user.update',
    entityType: 'user',
    entityId: id,
    details: { role: nextRole, jobCode: nextJobCode, jobTitleAr: nextTitleAr, isActive: nextActive === 1 },
  });

  res.json({ user: loadUserById(id) });
});

// ---------------------------------------------------------------------------
// REPORTS & CSV EXPORTS
// ---------------------------------------------------------------------------

app.get('/api/reports/summary', requireAuth, requirePermission('reports.view'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const range = String(req.query.range || 'month');
  const from = req.query.from ? String(req.query.from) : undefined;
  const to = req.query.to ? String(req.query.to) : undefined;
  const { startIso, endIso } = getDateWindow(range, from, to);
  const canFinancial = hasPermission(req.authUser, 'reports.financial');

  const salesByEmployee = db
    .prepare(
      `SELECT u.id, u.name, u.job_code, u.job_title_ar, COUNT(s.id) AS tx_count, COALESCE(SUM(s.total_amount), 0) AS total_sales, COALESCE(SUM(s.discount_amount), 0) AS total_discounts
       FROM sales s
       JOIN users u ON u.id = s.cashier_id
       WHERE s.account_id = ? AND s.created_at BETWEEN ? AND ?
       GROUP BY u.id ORDER BY total_sales DESC`,
    )
    .all(accountId, startIso, endIso);

  const salesByCategory = db
    .prepare(
      `SELECT COALESCE(c.name_ar, 'غير مصنف') AS category_ar, COALESCE(c.name_en, 'Uncategorized') AS category_en,
              SUM(si.quantity - si.returned_qty) AS units_sold, SUM(si.line_total) AS revenue
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       JOIN products p ON p.id = si.product_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE s.account_id = ? AND s.created_at BETWEEN ? AND ?
       GROUP BY p.category_id ORDER BY revenue DESC`,
    )
    .all(accountId, startIso, endIso);

  const lowAndOutStock = db
    .prepare(
      `SELECT id, sku, barcode, name_ar, name_en, stock_qty, min_stock, purchase_cost, selling_price
       FROM products WHERE account_id = ? AND is_archived = 0 AND stock_qty <= min_stock ORDER BY stock_qty ASC`,
    )
    .all(accountId);

  const expensesByCategory = canFinancial
    ? db
        .prepare(
          `SELECT category, SUM(amount) AS total_amount, COUNT(*) AS entries
           FROM expenses WHERE account_id = ? AND status = 'approved' AND created_at BETWEEN ? AND ?
           GROUP BY category ORDER BY total_amount DESC`,
        )
        .all(accountId, startIso, endIso)
    : [];

  res.json({
    window: { startIso, endIso },
    salesByEmployee,
    salesByCategory,
    lowAndOutStock,
    expensesByCategory,
  });
});

// ---------------------------------------------------------------------------
// NOTIFICATIONS, AUDIT LOGS, SETTINGS & BACKUPS
// ---------------------------------------------------------------------------

app.get('/api/notifications', requireAuth, (req, res) => {
  const accountId = req.authUser!.accountId;
  const role = req.authUser!.role;
  const rows =
    role === 'owner'
      ? db.prepare(`SELECT * FROM notifications WHERE account_id = ? ORDER BY created_at DESC LIMIT 40`).all(accountId)
      : db
          .prepare(`SELECT * FROM notifications WHERE account_id = ? AND target_role IN ('all', ?) ORDER BY created_at DESC LIMIT 40`)
          .all(accountId, role);
  res.json({ notifications: rows });
});

app.post('/api/notifications/:id/read', requireAuth, (req, res) => {
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE id = ? AND account_id = ?`).run(
    String(req.params.id),
    req.authUser!.accountId,
  );
  res.json({ ok: true });
});

app.get('/api/audit-logs', requireAuth, requirePermission('audit.view'), (req, res) => {
  const logs = db
    .prepare(`SELECT * FROM audit_logs WHERE account_id = ? ORDER BY created_at DESC LIMIT 150`)
    .all(req.authUser!.accountId);
  res.json({ logs });
});

app.put('/api/settings/:key', requireAuth, (req, res) => {
  const key = String(req.params.key);
  if (key === 'business') {
    if (!hasPermission(req.authUser, 'settings.manage') && !hasPermission(req.authUser, 'branding.manage')) {
      res.status(403).json({ error: 'Permission denied: settings.manage' });
      return;
    }
  } else if (!hasPermission(req.authUser, 'settings.manage')) {
    res.status(403).json({ error: 'Permission denied: settings.manage' });
    return;
  }

  if (!['business', 'stockPolicy', 'scanner', 'receipt', 'paymentMethods'].includes(key)) {
    res.status(400).json({ error: 'Unknown settings key' });
    return;
  }
  const accountId = req.authUser!.accountId;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO settings (account_id, key, value_json, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(account_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
  ).run(accountId, key, JSON.stringify(req.body || {}), now);

  writeAuditLog({
    accountId,
    userId: req.authUser!.id,
    userName: req.authUser!.name,
    action: 'settings.update',
    entityType: 'settings',
    entityId: key,
  });

  res.json({ ok: true, value: req.body });
});

app.get('/api/backups', requireAuth, requirePermission('backups.manage'), (req, res) => {
  const rows = db
    .prepare(
      `SELECT id, filename, created_by, size_bytes, record_counts_json, created_at
       FROM backups WHERE account_id = ? ORDER BY created_at DESC LIMIT 30`,
    )
    .all(req.authUser!.accountId) as Array<Record<string, unknown>>;
  res.json({
    backups: rows.map((r) => ({ ...r, recordCounts: JSON.parse(String(r.record_counts_json || '{}')) })),
  });
});

app.post('/api/backups', requireAuth, requirePermission('backups.manage'), (req, res) => {
  const accountId = req.authUser!.accountId;
  const tablesWithAccount = [
    'branches',
    'warehouses',
    'registers',
    'categories',
    'suppliers',
    'products',
    'customers',
    'sales',
    'returns',
    'purchase_orders',
    'expenses',
    'settings',
  ];
  const snapshot: Record<string, unknown[]> = {};
  const counts: Record<string, number> = {};

  for (const t of tablesWithAccount) {
    const rows = db.prepare(`SELECT * FROM ${t} WHERE account_id = ?`).all(accountId);
    snapshot[t] = rows;
    counts[t] = rows.length;
  }
  snapshot.sale_items = db
    .prepare(`SELECT si.* FROM sale_items si JOIN sales s ON s.id = si.sale_id WHERE s.account_id = ?`)
    .all(accountId);
  counts.sale_items = snapshot.sale_items.length;
  snapshot.return_items = db
    .prepare(`SELECT ri.* FROM return_items ri JOIN returns r ON r.id = ri.return_id WHERE r.account_id = ?`)
    .all(accountId);
  counts.return_items = snapshot.return_items.length;
  snapshot.purchase_order_items = db
    .prepare(`SELECT poi.* FROM purchase_order_items poi JOIN purchase_orders po ON po.id = poi.po_id WHERE po.account_id = ?`)
    .all(accountId);
  counts.purchase_order_items = snapshot.purchase_order_items.length;

  const slug = req.authUser!.accountCode.toLowerCase().replace(/[^a-z0-9-]/g, '');
  const payloadJson = JSON.stringify({ version: 2, accountId, exportedAt: new Date().toISOString(), data: snapshot });
  const id = `bkp-${crypto.randomUUID().slice(0, 8)}`;
  const filename = `severo-${slug}-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO backups (id, account_id, filename, created_by, size_bytes, record_counts_json, payload_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, accountId, filename, req.authUser!.name, Buffer.byteLength(payloadJson, 'utf8'), JSON.stringify(counts), payloadJson, now);

  writeAuditLog({
    accountId,
    userId: req.authUser!.id,
    userName: req.authUser!.name,
    action: 'backup.create',
    entityType: 'backup',
    entityId: id,
    details: { filename, counts },
  });

  res.status(201).json({ id, filename, counts, created_at: now });
});

app.get('/api/backups/:id/download', requireAuth, requirePermission('backups.manage'), (req, res) => {
  const row = db
    .prepare(`SELECT filename, payload_json FROM backups WHERE id = ? AND account_id = ?`)
    .get(String(req.params.id), req.authUser!.accountId) as { filename: string; payload_json: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Backup not found' });
    return;
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${row.filename.replace(/[^a-zA-Z0-9._-]/g, '_')}"`);
  res.send(row.payload_json);
});

app.post('/api/backups/:id/restore', requireAuth, requirePermission('backups.manage'), (req, res) => {
  const accountId = req.authUser!.accountId;
  if (req.body?.confirm !== 'RESTORE') {
    res.status(400).json({ error: 'Confirmation token RESTORE is required' });
    return;
  }
  const row = db
    .prepare(`SELECT filename, payload_json FROM backups WHERE id = ? AND account_id = ?`)
    .get(String(req.params.id), accountId) as { filename: string; payload_json: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Backup not found' });
    return;
  }
  const parsed = JSON.parse(row.payload_json) as { version?: number; data?: Record<string, Array<Record<string, unknown>>> };
  if (!parsed?.data?.products || !parsed?.data?.categories) {
    res.status(400).json({ error: 'Invalid backup archive structure' });
    return;
  }

  withTransaction(() => {
    if (Array.isArray(parsed.data?.settings)) {
      const stmt = db.prepare(
        `INSERT INTO settings (account_id, key, value_json, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(account_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      );
      for (const s of parsed.data.settings) {
        stmt.run(accountId, String(s.key), String(s.value_json), String(s.updated_at));
      }
    }
    if (Array.isArray(parsed.data?.products)) {
      const pStmt = db.prepare(
        `INSERT INTO products (
          id, account_id, sku, barcode, secondary_barcodes_json, name_ar, name_en, category_id, brand,
          description_ar, description_en, image_url, supplier_id, purchase_cost, selling_price,
          wholesale_price, unit, tax_rate, stock_qty, min_stock, max_stock, shelf_location,
          variants_json, status, is_archived, is_demo, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          stock_qty = excluded.stock_qty, selling_price = excluded.selling_price, purchase_cost = excluded.purchase_cost, updated_at = excluded.updated_at`,
      );
      for (const p of parsed.data.products) {
        pStmt.run(
          String(p.id), accountId, String(p.sku), String(p.barcode), String(p.secondary_barcodes_json || '[]'),
          String(p.name_ar), String(p.name_en), p.category_id ? String(p.category_id) : null, String(p.brand || ''),
          String(p.description_ar || ''), String(p.description_en || ''), String(p.image_url || ''),
          p.supplier_id ? String(p.supplier_id) : null, Number(p.purchase_cost || 0), Number(p.selling_price || 0),
          Number(p.wholesale_price || 0), String(p.unit || 'piece'), Number(p.tax_rate || 0), Number(p.stock_qty || 0),
          Number(p.min_stock || 5), Number(p.max_stock || 200), String(p.shelf_location || ''),
          String(p.variants_json || '[]'), String(p.status || 'active'), Number(p.is_archived || 0),
          Number(p.is_demo || 0), String(p.created_at), String(p.updated_at),
        );
      }
    }
  });

  writeAuditLog({
    accountId,
    userId: req.authUser!.id,
    userName: req.authUser!.name,
    action: 'backup.restore',
    entityType: 'backup',
    entityId: String(req.params.id),
    details: { filename: row.filename },
  });

  res.json({ ok: true, restoredFrom: row.filename });
});

// ---------------------------------------------------------------------------
// SERVER BOOTSTRAP (VITE DEV MIDDLEWARE OR STATIC DIST)
// ---------------------------------------------------------------------------

async function startServer() {
  const PORT = Number(
    process.env.DEFAULT_APP_PORT ||
      (process.env.NGINX_PORT && process.env.PORT === process.env.NGINX_PORT ? 3000 : process.env.PORT) ||
      3000,
  );

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    // Serve a clean no-WebSocket /@vite/client module because HMR is disabled,
    // preventing browser WebSocket connection errors and unhandled rejections.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export class ErrorOverlay extends HTMLElement {}
if (typeof customElements !== 'undefined' && !customElements.get('vite-error-overlay')) {
  customElements.define('vite-error-overlay', ErrorOverlay);
}
export function updateStyle(id, content) {
  if (typeof document === 'undefined') return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) {
  return url;
}
`);
    });

    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Severo POS server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
