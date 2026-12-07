import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_BRAND_THEME } from '../src/lib/brandTheme';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'alkhwarizmi.db');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
`);

function tableExists(tableName: string): boolean {
  const row = db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(tableName) as { name: string } | undefined;
  return Boolean(row);
}

function getColumnNames(tableName: string): string[] {
  if (!tableExists(tableName)) return [];
  const rows = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>;
  return rows.map((r) => r.name);
}

function addColumnIfMissing(tableName: string, columnName: string, definitionSql: string): void {
  const cols = getColumnNames(tableName);
  if (cols.length > 0 && !cols.includes(columnName)) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definitionSql}`);
  }
}

export function initSchema(): void {
  // Always ensure master accounts & job_roles tables exist first
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      industry TEXT NOT NULL DEFAULT 'retail',
      tagline_ar TEXT NOT NULL DEFAULT '',
      tagline_en TEXT NOT NULL DEFAULT '',
      logo_url TEXT NOT NULL DEFAULT '',
      theme_json TEXT NOT NULL DEFAULT '{}',
      is_active INTEGER NOT NULL DEFAULT 1,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS job_roles (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      job_code TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      title_en TEXT NOT NULL,
      base_role TEXT NOT NULL CHECK(base_role IN ('owner','supervisor','cashier')),
      permissions_json TEXT NOT NULL DEFAULT '[]',
      max_discount_percent REAL NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      UNIQUE(account_id, job_code)
    );
  `);

  const now = new Date().toISOString();
  db.prepare(
    `INSERT OR IGNORE INTO accounts (id, code, name_ar, name_en, industry, tagline_ar, tagline_en, logo_url, theme_json, is_active, is_demo, created_at)
     VALUES ('acc-alkhwarizmi', 'ACC-KHW', 'مكتبة الخوارزمي', 'Al-Khwarizmi Bookstore', 'Bookstore & Stationery',
             'عميل على منصة Severo · القاهرة · الجنيه المصري', 'Severo Workspace · Cairo · Bookstore & Stationery',
             '', ?, 1, 1, ?)`,
  ).run(JSON.stringify(DEFAULT_BRAND_THEME), now);

  // Detect legacy single-tenant schema (when settings exists without account_id) and upgrade non-destructively
  const legacySettingsCols = getColumnNames('settings');
  if (legacySettingsCols.length > 0 && !legacySettingsCols.includes('account_id')) {
    db.exec(`PRAGMA foreign_keys = OFF;`);
    db.exec(`BEGIN IMMEDIATE;`);
    try {
      const simpleTables = [
        'branches',
        'warehouses',
        'registers',
        'categories',
        'suppliers',
        'inventory_movements',
        'cash_shifts',
        'cash_movements',
        'loyalty_transactions',
        'expenses',
        'notifications',
        'audit_logs',
        'backups',
      ];
      for (const tbl of simpleTables) {
        addColumnIfMissing(tbl, 'account_id', `TEXT NOT NULL DEFAULT 'acc-alkhwarizmi'`);
      }

      addColumnIfMissing('users', 'account_id', `TEXT NOT NULL DEFAULT 'acc-alkhwarizmi'`);
      addColumnIfMissing('users', 'job_id', `TEXT DEFAULT NULL`);
      addColumnIfMissing('users', 'job_code', `TEXT NOT NULL DEFAULT ''`);
      addColumnIfMissing('users', 'job_title_ar', `TEXT NOT NULL DEFAULT ''`);
      addColumnIfMissing('users', 'job_title_en', `TEXT NOT NULL DEFAULT ''`);

      // Rebuild settings with composite PK (account_id, key)
      db.exec(`
        CREATE TABLE settings_new (
          account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi',
          key TEXT NOT NULL,
          value_json TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (account_id, key)
        );
        INSERT INTO settings_new (account_id, key, value_json, updated_at)
        SELECT 'acc-alkhwarizmi', key, value_json, updated_at FROM settings;
        DROP TABLE settings;
        ALTER TABLE settings_new RENAME TO settings;
      `);

      // Rebuild products with UNIQUE(account_id, sku)
      db.exec(`
        CREATE TABLE products_new (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
          sku TEXT NOT NULL,
          barcode TEXT NOT NULL,
          secondary_barcodes_json TEXT NOT NULL DEFAULT '[]',
          name_ar TEXT NOT NULL,
          name_en TEXT NOT NULL,
          category_id TEXT REFERENCES categories(id),
          brand TEXT NOT NULL DEFAULT '',
          description_ar TEXT NOT NULL DEFAULT '',
          description_en TEXT NOT NULL DEFAULT '',
          image_url TEXT NOT NULL DEFAULT '',
          supplier_id TEXT REFERENCES suppliers(id),
          purchase_cost REAL NOT NULL DEFAULT 0,
          selling_price REAL NOT NULL DEFAULT 0,
          wholesale_price REAL NOT NULL DEFAULT 0,
          unit TEXT NOT NULL DEFAULT 'piece',
          tax_rate REAL NOT NULL DEFAULT 0,
          stock_qty REAL NOT NULL DEFAULT 0,
          min_stock REAL NOT NULL DEFAULT 5,
          max_stock REAL NOT NULL DEFAULT 200,
          shelf_location TEXT NOT NULL DEFAULT '',
          variants_json TEXT NOT NULL DEFAULT '[]',
          status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
          is_archived INTEGER NOT NULL DEFAULT 0,
          is_demo INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(account_id, sku)
        );
        INSERT INTO products_new (
          id, account_id, sku, barcode, secondary_barcodes_json, name_ar, name_en, category_id, brand,
          description_ar, description_en, image_url, supplier_id, purchase_cost, selling_price,
          wholesale_price, unit, tax_rate, stock_qty, min_stock, max_stock, shelf_location,
          variants_json, status, is_archived, is_demo, created_at, updated_at
        )
        SELECT
          id, 'acc-alkhwarizmi', sku, barcode, secondary_barcodes_json, name_ar, name_en, category_id, brand,
          description_ar, description_en, image_url, supplier_id, purchase_cost, selling_price,
          wholesale_price, unit, tax_rate, stock_qty, min_stock, max_stock, shelf_location,
          variants_json, status, is_archived, is_demo, created_at, updated_at
        FROM products;
        DROP TABLE products;
        ALTER TABLE products_new RENAME TO products;
      `);

      // Rebuild customers with UNIQUE(account_id, code)
      db.exec(`
        CREATE TABLE customers_new (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
          code TEXT NOT NULL,
          full_name TEXT NOT NULL,
          phone TEXT NOT NULL,
          email TEXT NOT NULL DEFAULT '',
          address TEXT NOT NULL DEFAULT '',
          customer_group TEXT NOT NULL DEFAULT 'retail',
          preferred_payment_method TEXT NOT NULL DEFAULT 'cash',
          discount_percent REAL NOT NULL DEFAULT 0,
          loyalty_points INTEGER NOT NULL DEFAULT 0,
          account_balance REAL NOT NULL DEFAULT 0,
          credit_limit REAL NOT NULL DEFAULT 0,
          notes TEXT NOT NULL DEFAULT '',
          user_id TEXT REFERENCES users(id),
          is_demo INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          UNIQUE(account_id, code)
        );
        INSERT INTO customers_new (
          id, account_id, code, full_name, phone, email, address, customer_group, preferred_payment_method,
          discount_percent, loyalty_points, account_balance, credit_limit, notes, user_id, is_demo, created_at
        )
        SELECT
          id, 'acc-alkhwarizmi', code, full_name, phone, email, address, customer_group,
          COALESCE(preferred_payment_method, 'cash'),
          discount_percent, loyalty_points, account_balance, credit_limit, notes, user_id, is_demo, created_at
        FROM customers;
        DROP TABLE customers;
        ALTER TABLE customers_new RENAME TO customers;
      `);

      // Rebuild sales with UNIQUE(account_id, invoice_number) and UNIQUE(account_id, client_tx_id)
      db.exec(`
        CREATE TABLE sales_new (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
          invoice_number TEXT NOT NULL,
          client_tx_id TEXT,
          branch_id TEXT NOT NULL REFERENCES branches(id),
          register_id TEXT NOT NULL REFERENCES registers(id),
          shift_id TEXT REFERENCES cash_shifts(id),
          cashier_id TEXT NOT NULL REFERENCES users(id),
          customer_id TEXT REFERENCES customers(id),
          status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('completed','partially_returned','returned','voided')),
          subtotal REAL NOT NULL,
          discount_amount REAL NOT NULL DEFAULT 0,
          tax_amount REAL NOT NULL DEFAULT 0,
          total_amount REAL NOT NULL,
          cost_total REAL NOT NULL DEFAULT 0,
          paid_amount REAL NOT NULL,
          change_due REAL NOT NULL DEFAULT 0,
          payment_methods_json TEXT NOT NULL DEFAULT '[]',
          notes TEXT NOT NULL DEFAULT '',
          is_offline_synced INTEGER NOT NULL DEFAULT 0,
          is_demo INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          UNIQUE(account_id, invoice_number),
          UNIQUE(account_id, client_tx_id)
        );
        INSERT INTO sales_new (
          id, account_id, invoice_number, client_tx_id, branch_id, register_id, shift_id, cashier_id, customer_id,
          status, subtotal, discount_amount, tax_amount, total_amount, cost_total, paid_amount, change_due,
          payment_methods_json, notes, is_offline_synced, is_demo, created_at
        )
        SELECT
          id, 'acc-alkhwarizmi', invoice_number, client_tx_id, branch_id, register_id, shift_id, cashier_id, customer_id,
          status, subtotal, discount_amount, tax_amount, total_amount, cost_total, paid_amount, change_due,
          payment_methods_json, notes, is_offline_synced, is_demo, created_at
        FROM sales;
        DROP TABLE sales;
        ALTER TABLE sales_new RENAME TO sales;
      `);

      // Rebuild returns & purchase_orders with tenant-scoped unique numbers
      db.exec(`
        CREATE TABLE returns_new (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
          return_number TEXT NOT NULL,
          sale_id TEXT NOT NULL REFERENCES sales(id),
          user_id TEXT NOT NULL REFERENCES users(id),
          approved_by TEXT REFERENCES users(id),
          refund_method TEXT NOT NULL DEFAULT 'cash',
          total_refund REAL NOT NULL,
          reason TEXT NOT NULL DEFAULT '',
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          UNIQUE(account_id, return_number)
        );
        INSERT INTO returns_new (id, account_id, return_number, sale_id, user_id, approved_by, refund_method, total_refund, reason, notes, created_at)
        SELECT id, 'acc-alkhwarizmi', return_number, sale_id, user_id, approved_by, refund_method, total_refund, reason, notes, created_at FROM returns;
        DROP TABLE returns;
        ALTER TABLE returns_new RENAME TO returns;

        CREATE TABLE purchase_orders_new (
          id TEXT PRIMARY KEY,
          account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
          po_number TEXT NOT NULL,
          supplier_id TEXT NOT NULL REFERENCES suppliers(id),
          branch_id TEXT NOT NULL REFERENCES branches(id),
          status TEXT NOT NULL CHECK(status IN ('draft','approved','partial','received','cancelled')),
          subtotal REAL NOT NULL DEFAULT 0,
          discount_amount REAL NOT NULL DEFAULT 0,
          tax_amount REAL NOT NULL DEFAULT 0,
          total_amount REAL NOT NULL DEFAULT 0,
          paid_amount REAL NOT NULL DEFAULT 0,
          notes TEXT NOT NULL DEFAULT '',
          created_by TEXT NOT NULL REFERENCES users(id),
          approved_by TEXT REFERENCES users(id),
          created_at TEXT NOT NULL,
          received_at TEXT,
          UNIQUE(account_id, po_number)
        );
        INSERT INTO purchase_orders_new (id, account_id, po_number, supplier_id, branch_id, status, subtotal, discount_amount, tax_amount, total_amount, paid_amount, notes, created_by, approved_by, created_at, received_at)
        SELECT id, 'acc-alkhwarizmi', po_number, supplier_id, branch_id, status, subtotal, discount_amount, tax_amount, total_amount, paid_amount, notes, created_by, approved_by, created_at, received_at FROM purchase_orders;
        DROP TABLE purchase_orders;
        ALTER TABLE purchase_orders_new RENAME TO purchase_orders;
      `);

      db.exec(`COMMIT;`);
    } catch (err) {
      try {
        db.exec(`ROLLBACK;`);
      } catch {
        // ignore
      }
      db.exec(`PRAGMA foreign_keys = ON;`);
      throw err;
    }
    db.exec(`PRAGMA foreign_keys = ON;`);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS branches (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS warehouses (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
      branch_id TEXT NOT NULL REFERENCES branches(id),
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS registers (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
      branch_id TEXT NOT NULL REFERENCES branches(id),
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('owner','supervisor','cashier','customer')),
      job_id TEXT REFERENCES job_roles(id),
      job_code TEXT NOT NULL DEFAULT '',
      job_title_ar TEXT NOT NULL DEFAULT '',
      job_title_en TEXT NOT NULL DEFAULT '',
      permissions_json TEXT NOT NULL DEFAULT '[]',
      max_discount_percent REAL NOT NULL DEFAULT 0,
      branch_id TEXT REFERENCES branches(id),
      register_id TEXT REFERENCES registers(id),
      is_active INTEGER NOT NULL DEFAULT 1,
      is_protected_owner INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      parent_id TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
      name TEXT NOT NULL,
      contact_person TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      tax_id TEXT NOT NULL DEFAULT '',
      payment_terms TEXT NOT NULL DEFAULT 'Cash / 30 Days',
      balance REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
      sku TEXT NOT NULL,
      barcode TEXT NOT NULL,
      secondary_barcodes_json TEXT NOT NULL DEFAULT '[]',
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      category_id TEXT REFERENCES categories(id),
      brand TEXT NOT NULL DEFAULT '',
      description_ar TEXT NOT NULL DEFAULT '',
      description_en TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      supplier_id TEXT REFERENCES suppliers(id),
      purchase_cost REAL NOT NULL DEFAULT 0,
      selling_price REAL NOT NULL DEFAULT 0,
      wholesale_price REAL NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT 'piece',
      tax_rate REAL NOT NULL DEFAULT 0,
      stock_qty REAL NOT NULL DEFAULT 0,
      min_stock REAL NOT NULL DEFAULT 5,
      max_stock REAL NOT NULL DEFAULT 200,
      shelf_location TEXT NOT NULL DEFAULT '',
      variants_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
      is_archived INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(account_id, sku)
    );

    CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(account_id, barcode);
    CREATE INDEX IF NOT EXISTS idx_products_category ON products(account_id, category_id);

    CREATE TABLE IF NOT EXISTS inventory_movements (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
      product_id TEXT NOT NULL REFERENCES products(id),
      warehouse_id TEXT REFERENCES warehouses(id),
      branch_id TEXT REFERENCES branches(id),
      change_qty REAL NOT NULL,
      previous_qty REAL NOT NULL,
      new_qty REAL NOT NULL,
      reason TEXT NOT NULL,
      source_type TEXT NOT NULL,
      source_id TEXT NOT NULL DEFAULT '',
      user_id TEXT REFERENCES users(id),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_inv_mov_product ON inventory_movements(account_id, product_id, created_at);

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
      code TEXT NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      customer_group TEXT NOT NULL DEFAULT 'retail',
      preferred_payment_method TEXT NOT NULL DEFAULT 'cash',
      discount_percent REAL NOT NULL DEFAULT 0,
      loyalty_points INTEGER NOT NULL DEFAULT 0,
      account_balance REAL NOT NULL DEFAULT 0,
      credit_limit REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      user_id TEXT REFERENCES users(id),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE(account_id, code)
    );

    CREATE INDEX IF NOT EXISTS idx_customers_code ON customers(account_id, code);
    CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(account_id, phone);

    CREATE TABLE IF NOT EXISTS cash_shifts (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
      register_id TEXT NOT NULL REFERENCES registers(id),
      branch_id TEXT NOT NULL REFERENCES branches(id),
      user_id TEXT NOT NULL REFERENCES users(id),
      status TEXT NOT NULL CHECK(status IN ('open','closed')),
      opening_cash REAL NOT NULL DEFAULT 0,
      expected_cash REAL NOT NULL DEFAULT 0,
      actual_cash REAL,
      cash_difference REAL,
      discrepancy_reason TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      opened_at TEXT NOT NULL,
      closed_at TEXT,
      reviewed_by TEXT REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS cash_movements (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
      shift_id TEXT NOT NULL REFERENCES cash_shifts(id),
      type TEXT NOT NULL CHECK(type IN ('deposit','withdrawal','correction')),
      amount REAL NOT NULL,
      reason TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sales (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
      invoice_number TEXT NOT NULL,
      client_tx_id TEXT,
      branch_id TEXT NOT NULL REFERENCES branches(id),
      register_id TEXT NOT NULL REFERENCES registers(id),
      shift_id TEXT REFERENCES cash_shifts(id),
      cashier_id TEXT NOT NULL REFERENCES users(id),
      customer_id TEXT REFERENCES customers(id),
      status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('completed','partially_returned','returned','voided')),
      subtotal REAL NOT NULL,
      discount_amount REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL,
      cost_total REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL,
      change_due REAL NOT NULL DEFAULT 0,
      payment_methods_json TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      is_offline_synced INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE(account_id, invoice_number),
      UNIQUE(account_id, client_tx_id)
    );

    CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(account_id, created_at);

    CREATE TABLE IF NOT EXISTS sale_items (
      id TEXT PRIMARY KEY,
      sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id),
      product_name_ar TEXT NOT NULL,
      product_name_en TEXT NOT NULL,
      sku TEXT NOT NULL,
      barcode TEXT NOT NULL,
      quantity REAL NOT NULL,
      returned_qty REAL NOT NULL DEFAULT 0,
      unit_price REAL NOT NULL,
      unit_cost REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS returns (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
      return_number TEXT NOT NULL,
      sale_id TEXT NOT NULL REFERENCES sales(id),
      user_id TEXT NOT NULL REFERENCES users(id),
      approved_by TEXT REFERENCES users(id),
      refund_method TEXT NOT NULL DEFAULT 'cash',
      total_refund REAL NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE(account_id, return_number)
    );

    CREATE TABLE IF NOT EXISTS return_items (
      id TEXT PRIMARY KEY,
      return_id TEXT NOT NULL REFERENCES returns(id) ON DELETE CASCADE,
      sale_item_id TEXT NOT NULL REFERENCES sale_items(id),
      product_id TEXT NOT NULL REFERENCES products(id),
      quantity REAL NOT NULL,
      condition TEXT NOT NULL CHECK(condition IN ('resellable','damaged')),
      restocked INTEGER NOT NULL DEFAULT 0,
      refund_amount REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS purchase_orders (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
      po_number TEXT NOT NULL,
      supplier_id TEXT NOT NULL REFERENCES suppliers(id),
      branch_id TEXT NOT NULL REFERENCES branches(id),
      status TEXT NOT NULL CHECK(status IN ('draft','approved','partial','received','cancelled')),
      subtotal REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL REFERENCES users(id),
      approved_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL,
      received_at TEXT,
      UNIQUE(account_id, po_number)
    );

    CREATE TABLE IF NOT EXISTS purchase_order_items (
      id TEXT PRIMARY KEY,
      po_id TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id),
      ordered_qty REAL NOT NULL,
      received_qty REAL NOT NULL DEFAULT 0,
      unit_cost REAL NOT NULL,
      line_total REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS loyalty_transactions (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
      customer_id TEXT NOT NULL REFERENCES customers(id),
      sale_id TEXT REFERENCES sales(id),
      points_delta INTEGER NOT NULL,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
      category TEXT NOT NULL,
      amount REAL NOT NULL,
      expense_date TEXT NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      description TEXT NOT NULL DEFAULT '',
      user_id TEXT NOT NULL REFERENCES users(id),
      status TEXT NOT NULL DEFAULT 'approved' CHECK(status IN ('pending','approved','rejected')),
      shift_id TEXT REFERENCES cash_shifts(id),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
      target_role TEXT NOT NULL DEFAULT 'all',
      title_ar TEXT NOT NULL,
      title_en TEXT NOT NULL,
      message_ar TEXT NOT NULL,
      message_en TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'info' CHECK(severity IN ('info','warning','critical')),
      is_read INTEGER NOT NULL DEFAULT 0,
      link_tab TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
      user_id TEXT,
      user_name TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL DEFAULT '',
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi',
      key TEXT NOT NULL,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (account_id, key)
    );

    CREATE TABLE IF NOT EXISTS backups (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL DEFAULT 'acc-alkhwarizmi' REFERENCES accounts(id),
      filename TEXT NOT NULL,
      created_by TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      record_counts_json TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_users_account_job_code
      ON users(account_id, job_code) WHERE job_code <> '';
  `);

  // Backfill job codes/titles on legacy users without job_code
  const usersWithoutJob = db
    .prepare(`SELECT id, account_id, role FROM users WHERE job_code = '' AND role != 'customer'`)
    .all() as Array<{ id: string; account_id: string; role: string }>;
  for (let idx = 0; idx < usersWithoutJob.length; idx++) {
    const u = usersWithoutJob[idx];
    const prefix = u.account_id === 'acc-drphone' ? 'DRP' : u.account_id === 'acc-mas' ? 'MAS' : 'KHW';
    const roleTag = u.role === 'owner' ? 'MGR' : u.role === 'supervisor' ? 'SUP' : 'CSH';
    const code = `JOB-${prefix}-${roleTag}${idx > 0 && u.role !== 'owner' ? `-${idx}` : ''}`;
    const titleAr = u.role === 'owner' ? 'مدير الحساب' : u.role === 'supervisor' ? 'مشرف فرع' : 'كاشير مبيعات';
    const titleEn = u.role === 'owner' ? 'Account Manager' : u.role === 'supervisor' ? 'Branch Supervisor' : 'POS Cashier';
    const exists = db
      .prepare(`SELECT id FROM users WHERE account_id = ? AND job_code = ? AND id != ?`)
      .get(u.account_id, code, u.id);
    const finalCode = exists ? `${code}-${u.id.slice(-3).toUpperCase()}` : code;
    db.prepare(`UPDATE users SET job_code = ?, job_title_ar = ?, job_title_en = ? WHERE id = ?`).run(
      finalCode,
      titleAr,
      titleEn,
      u.id,
    );
  }
}

export function withTransaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback failure when transaction already aborted
    }
    throw err;
  }
}
