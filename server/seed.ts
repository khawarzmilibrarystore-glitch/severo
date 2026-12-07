import { db } from './db';
import { DEFAULT_SCANNER_CONFIG } from '../src/lib/barcodeEngine';
import { DEFAULT_BRAND_THEME, DR_PHONE_BRAND_THEME, MAS_BRAND_THEME } from '../src/lib/brandTheme';
import { DEFAULT_ROLE_PERMISSIONS } from '../src/lib/rbac';

function seedAccountSettings(accountId: string, businessOverride: Record<string, unknown>) {
  const now = new Date().toISOString();
  const defaultSettings: Record<string, unknown> = {
    business: {
      nameAr: 'مكتبة الخوارزمي',
      nameEn: 'Al-Khwarizmi Bookstore & Stationery',
      branchAddress: '18 شارع طلعت حرب، وسط البلد، القاهرة',
      phone: '+20 2 2392 4810',
      taxRegistrationNumber: '',
      currency: 'EGP',
      timezone: 'Africa/Cairo',
      dateFormat: 'dd/MM/yyyy',
      defaultTaxRate: 0,
      taxInclusive: true,
      loyaltyPointsPerEgp: 50,
      coinsEarnedPerEgp: 50,
      coinsPerOneEgp: 1000,
      ...businessOverride,
    },
    stockPolicy: {
      allowNegativeStock: false,
      reserveHeldStock: false,
      lowStockAlertEnabled: true,
    },
    scanner: DEFAULT_SCANNER_CONFIG,
    receipt: {
      defaultPaperSize: '80mm',
      showLogo: true,
      showQr: true,
      isLegalTaxInvoice: false,
      returnPolicyAr: 'الاستبدال والاسترجاع خلال 14 يوماً بأصل الفاتورة وبشرط سلامة المنتج.',
      returnPolicyEn: 'Returns and exchanges within 14 days with original receipt in resellable condition.',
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

  const setStmt = db.prepare(`INSERT OR IGNORE INTO settings (account_id, key, value_json, updated_at) VALUES (?, ?, ?, ?)`);
  for (const [k, v] of Object.entries(defaultSettings)) {
    setStmt.run(accountId, k, JSON.stringify(v), now);
  }
}

export function seedDefaultJobRolesForAccount(accountId: string, prefix: string): void {
  const now = new Date().toISOString();
  const cleanPrefix = prefix.replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 6) || 'ACC';
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO job_roles (id, account_id, job_code, title_ar, title_en, base_role, permissions_json, max_discount_percent, is_active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
  );

  stmt.run(
    `job-${accountId}-mgr`,
    accountId,
    `JOB-${cleanPrefix}-MGR`,
    'مدير الحساب',
    'Account Manager',
    'owner',
    JSON.stringify(DEFAULT_ROLE_PERMISSIONS.owner),
    100,
    now,
  );
  stmt.run(
    `job-${accountId}-sup`,
    accountId,
    `JOB-${cleanPrefix}-SUP`,
    'مشرف فرع ومخزون',
    'Branch Supervisor',
    'supervisor',
    JSON.stringify(DEFAULT_ROLE_PERMISSIONS.supervisor),
    25,
    now,
  );
  stmt.run(
    `job-${accountId}-csh`,
    accountId,
    `JOB-${cleanPrefix}-CSH`,
    'كاشير مبيعات',
    'POS Cashier',
    'cashier',
    JSON.stringify(DEFAULT_ROLE_PERMISSIONS.cashier),
    10,
    now,
  );
}

export function seedInitialCatalogAndSettings(): void {
  const now = new Date().toISOString();

  // 1. Seed Al-Khwarizmi Client Account (Tenant #1)
  db.prepare(
    `INSERT OR IGNORE INTO accounts (id, code, name_ar, name_en, industry, tagline_ar, tagline_en, logo_url, theme_json, is_active, is_demo, created_at)
     VALUES ('acc-alkhwarizmi', 'ACC-KHW', 'مكتبة الخوارزمي', 'Al-Khwarizmi Bookstore', 'Bookstore & Stationery',
             'عميل مكتبات وأدوات مكتبية على منصة Severo', 'Bookstore & Stationery Client on Severo',
             '', ?, 1, 1, ?)`,
  ).run(JSON.stringify(DEFAULT_BRAND_THEME), now);
  seedDefaultJobRolesForAccount('acc-alkhwarizmi', 'KHW');

  const khwBranches = db
    .prepare(`SELECT COUNT(*) AS cnt FROM branches WHERE account_id = 'acc-alkhwarizmi'`)
    .get() as { cnt: number };
  if (khwBranches.cnt === 0) {
    db.prepare(
      `INSERT INTO branches (id, account_id, name_ar, name_en, address, phone, is_active, created_at) VALUES (?, 'acc-alkhwarizmi', ?, ?, ?, ?, 1, ?)`,
    ).run(
      'br-main',
      'الفرع الرئيسي — وسط البلد',
      'Main Branch — Downtown Cairo',
      '18 Talaat Harb St, Downtown, Cairo, Egypt',
      '+20 2 2392 4810',
      now,
    );
    db.prepare(
      `INSERT INTO branches (id, account_id, name_ar, name_en, address, phone, is_active, created_at) VALUES (?, 'acc-alkhwarizmi', ?, ?, ?, ?, 1, ?)`,
    ).run(
      'br-maadi',
      'فرع المعادي',
      'Maadi Branch',
      '42 Road 9, Maadi, Cairo, Egypt',
      '+20 2 2358 1190',
      now,
    );

    db.prepare(`INSERT INTO warehouses (id, account_id, branch_id, name_ar, name_en, is_default) VALUES (?, 'acc-alkhwarizmi', ?, ?, ?, 1)`).run(
      'wh-main',
      'br-main',
      'المخزن الرئيسي',
      'Main Storefront Warehouse',
    );
    db.prepare(`INSERT INTO warehouses (id, account_id, branch_id, name_ar, name_en, is_default) VALUES (?, 'acc-alkhwarizmi', ?, ?, ?, 0)`).run(
      'wh-maadi',
      'br-maadi',
      'مخزن المعادي',
      'Maadi Warehouse',
    );

    db.prepare(`INSERT INTO registers (id, account_id, branch_id, name_ar, name_en, is_active) VALUES (?, 'acc-alkhwarizmi', ?, ?, ?, 1)`).run(
      'reg-1',
      'br-main',
      'كاشير 1 — الصالة الأمامية',
      'Register 1 — Front Desk',
    );
    db.prepare(`INSERT INTO registers (id, account_id, branch_id, name_ar, name_en, is_active) VALUES (?, 'acc-alkhwarizmi', ?, ?, ?, 1)`).run(
      'reg-2',
      'br-main',
      'كاشير 2 — قسم الكتب',
      'Register 2 — Books Counter',
    );
  }

  const khwCats = db
    .prepare(`SELECT COUNT(*) AS cnt FROM categories WHERE account_id = 'acc-alkhwarizmi'`)
    .get() as { cnt: number };
  if (khwCats.cnt === 0) {
    const categories = [
      ['cat-pens', 'أقلام وكتابة', 'Pens & Writing', null, 1],
      ['cat-notebooks', 'دفاتر ومفكرات', 'Notebooks & Journals', null, 2],
      ['cat-paper', 'ورق طباعة وتصوير', 'Copy & Printing Paper', null, 3],
      ['cat-art', 'أدوات فنية ورسم', 'Art & Drawing Supplies', null, 4],
      ['cat-books', 'كتب ومراجع أدبية', 'Books & Literature', null, 5],
      ['cat-office', 'مستلزمات مكتبية', 'Office Supplies', null, 6],
      ['cat-school', 'أدوات مدرسية', 'School Supplies', null, 7],
      ['cat-gifts', 'هدايا ومنتجات إبداعية', 'Gifts & Creative Sets', null, 8],
    ] as const;
    const stmt = db.prepare(`INSERT INTO categories (id, account_id, name_ar, name_en, parent_id, sort_order) VALUES (?, 'acc-alkhwarizmi', ?, ?, ?, ?)`);
    for (const c of categories) {
      stmt.run(c[0], c[1], c[2], c[3], c[4]);
    }
  }

  const khwSuppliers = db
    .prepare(`SELECT COUNT(*) AS cnt FROM suppliers WHERE account_id = 'acc-alkhwarizmi'`)
    .get() as { cnt: number };
  if (khwSuppliers.cnt === 0) {
    const supStmt = db.prepare(
      `INSERT INTO suppliers (id, account_id, name, contact_person, phone, email, address, tax_id, payment_terms, balance, notes, is_demo, created_at)
       VALUES (?, 'acc-alkhwarizmi', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    );
    supStmt.run(
      'sup-1',
      'الشركة المصرية للأدوات المكتبية — الفجالة',
      'أ. طارق المنشاوي',
      '+20 100 412 8890',
      'sales@faggala-stationery.example',
      'شارع الفجالة، القاهرة',
      '304-981-221',
      'آجل 30 يوم',
      4250,
      'مورد رئيسي للأقلام والورق (بيانات تجريبية)',
      now,
    );
    supStmt.run(
      'sup-2',
      'دار الخوارزمي للنشر والتوزيع',
      'أ. سلمى عبد الرحمن',
      '+20 111 774 3320',
      'orders@dar-alkhwarizmi.example',
      'مدينة نصر، القاهرة',
      '419-220-874',
      'نقدي / 15 يوم',
      0,
      'كتب الأدب والرياضيات والتصميم (بيانات تجريبية)',
      now,
    );
  }

  const khwProducts = db
    .prepare(`SELECT COUNT(*) AS cnt FROM products WHERE account_id = 'acc-alkhwarizmi'`)
    .get() as { cnt: number };
  if (khwProducts.cnt === 0) {
    const prodStmt = db.prepare(
      `INSERT INTO products (
        id, account_id, sku, barcode, secondary_barcodes_json, name_ar, name_en, category_id, brand,
        description_ar, description_en, image_url, supplier_id, purchase_cost, selling_price,
        wholesale_price, unit, tax_rate, stock_qty, min_stock, max_stock, shelf_location,
        variants_json, status, is_archived, is_demo, created_at, updated_at
      ) VALUES (?, 'acc-alkhwarizmi', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 0, 1, ?, ?)`,
    );

    const demoProducts = [
      [
        'prd-1', 'AK-PEN-001', '6221007000112', '["6221007000119"]',
        'قلم حبر سائل نحاسي عنابي — سن رفيع', 'Burgundy Brass Fountain Pen — Fine Nib',
        'cat-pens', 'Al-Khwarizmi Signature',
        'قلم حبر سائل بتفاصيل نحاسية أنيقة ومناسب للكتابة الأدبية اليومية',
        'Refined burgundy and brushed copper fountain pen for daily literary writing',
        '/src/assets/images/product_fountain_pen_1796583739150.jpg',
        'sup-1', 210, 345, 295, 'piece', 14, 28, 6, 80, 'A1-01',
        '[{"attr":"Nib","value":"Fine 0.5mm"}]',
      ],
      [
        'prd-2', 'AK-NBK-002', '6221007000228', '[]',
        'دفتر كتان مخيط ورق كريمي — A5 (192 صفحة)', 'Stitched Linen Hardcover Notebook — A5 Cream Paper',
        'cat-notebooks', 'Al-Khwarizmi Press',
        'ورق كريمي 100 جم مقاوم لتسرب الحبر السائل مع شريط قراءة',
        '100gsm fountain-pen friendly cream parchment pages with ribbon marker',
        '/src/assets/images/product_parchment_notebook_1796583739222.jpg',
        'sup-1', 95, 165, 140, 'piece', 14, 45, 10, 150, 'B2-03',
        '[{"attr":"Size","value":"A5"},{"attr":"Color","value":"Burgundy / Parchment"}]',
      ],
      [
        'prd-3', 'AK-ART-003', '6221007000334', '[]',
        'علبة ألوان مائية خشبية احترافية 12 لون', 'Artisan Wooden Watercolor Pan Set — 12 Shades',
        'cat-art', 'Atelier Cairo',
        'ألوان مائية غنية بالأصباغ الطبيعية في علبة خشب الجوز',
        'Richly pigmented watercolor pans in handcrafted walnut travel palette',
        '/src/assets/images/product_art_palette_1796583739871.jpg',
        'sup-1', 390, 620, 540, 'set', 14, 12, 4, 40, 'C1-02', '[]',
      ],
      [
        'prd-4', 'AK-BK-004', '9789770934512', '["9789770934529"]',
        'كتاب الجبر والمقابلة — طبعة محققة مجلدة', 'Al-Jabr wal-Muqabala — Annotated Hardcover Edition',
        'cat-books', 'دار الخوارزمي',
        'طبعة تراثية فاخرة من كتاب الخوارزمي مع شروح رياضية حديثة',
        'Heritage cloth-bound edition of Al-Khwarizmi treatise',
        '/src/assets/images/product_arabic_books_1796583739223.jpg',
        'sup-2', 160, 280, 240, 'piece', 0, 19, 5, 60, 'D1-01', '[]',
      ],
      [
        'prd-5', 'AK-PAP-005', '6221007000556', '[]',
        'رزمة ورق طباعة A4 — 80 جم (500 ورقة)', 'Premium Copy Paper A4 — 80gsm (500 Sheets Ream)',
        'cat-paper', 'Nile Paper',
        'ورق أبيض ناصع للطباعة والتصوير عالي السرعة', 'Bright white multipurpose printing and copying paper',
        '', 'sup-1', 145, 195, 175, 'ream', 14, 64, 15, 200, 'P1-01', '[{"attr":"Size","value":"A4"}]',
      ],
      [
        'prd-6', 'AK-PEN-006', '6221007000662', '[]',
        'طقم أقلام جيل يابانية 0.5 مم — 6 ألوان', 'Japanese Gel Ink Pen Set 0.5mm — 6 Colors',
        'cat-pens', 'Sakura Line',
        'حبر جيل سريع الجفاف ومريح في الكتابة الطويلة', 'Smooth quick-dry gel pens for students and designers',
        '', 'sup-1', 65, 110, 92, 'pack', 14, 4, 8, 100, 'A2-04', '[]',
      ],
      [
        'prd-7', 'AK-SCH-007', '6221007000778', '[]',
        'طقم أدوات هندسية معدني — برجل ومسطرة ومنقلة', 'Precision Brass & Steel Geometry Compass Set',
        'cat-school', 'Heliopolis Tools',
        'طقم هندسي متين في حافظة معدنية مبطنة', 'Durable architectural and school geometry kit',
        '', 'sup-1', 75, 135, 115, 'set', 14, 22, 6, 80, 'S1-02', '[]',
      ],
      [
        'prd-8', 'AK-OFF-008', '6221007000884', '[]',
        'دباسة مكتبية معدنية ثقيلة + 1000 دبوس', 'Heavy-Duty Metal Desk Stapler + 1000 Staples',
        'cat-office', 'Kangaroo Office',
        'تدبس حتى 30 ورقة بسلاسة ومتانة عالية', 'All-metal office stapler with 30-sheet capacity',
        '', 'sup-1', 85, 145, 125, 'piece', 14, 0, 5, 50, 'O2-01', '[]',
      ],
      [
        'prd-9', 'AK-ART-009', '6221007000990', '[]',
        'اسكتش بوك رسم قطني 300 جم — 24 ورقة', '300gsm Cold-Pressed Cotton Sketchpad — 24 Sheets',
        'cat-art', 'Atelier Cairo',
        'ورق سميك مخصص للألوان المائية والأحبار والفحم', 'Heavyweight acid-free cotton paper',
        '', 'sup-1', 115, 190, 165, 'piece', 14, 16, 5, 60, 'C2-01', '[{"attr":"Size","value":"A4"}]',
      ],
      [
        'prd-10', 'AK-BK-010', '9789770934888', '[]',
        'أصول الخط العربي وفن الرقعة المعاصر', 'Foundations of Arabic Calligraphy & Modern Ruqah',
        'cat-books', 'دار الخوارزمي',
        'دليل عملي مصور لقواعد الخط العربي وتطبيقاته التصميمية', 'Illustrated guide to classical Arabic lettering',
        '/src/assets/images/product_arabic_books_1796583739223.jpg',
        'sup-2', 130, 240, 205, 'piece', 0, 11, 4, 40, 'D2-03', '[]',
      ],
      [
        'prd-11', 'AK-GFT-011', '6221007001102', '[]',
        'صندوق هدية الخطاط — قلم ريشة ومحبرة زجاجية', 'Calligrapher Gift Box — Nib Pen & Glass Inkwell',
        'cat-gifts', 'Al-Khwarizmi Signature',
        'طقم هدايا فاخر ملفوف بورق الكرافت والختم الشمعي', 'Curated literary gift box',
        '/src/assets/images/product_fountain_pen_1796583739150.jpg',
        'sup-2', 260, 450, 390, 'box', 14, 9, 3, 30, 'G1-01', '[]',
      ],
      [
        'prd-12', 'AK-OFF-012', '6221007001218', '[]',
        'حافظة مستندات جلدية بسحاب — A4 عنابي', 'Burgundy Faux-Leather Document Folio — A4',
        'cat-office', 'Al-Khwarizmi Signature',
        'حافظة أنيقة للأوراق واللوحيات مع جيوب للأقلام والبطاقات', 'Zippered A4 folio with pen loops',
        '', 'sup-1', 180, 310, 265, 'piece', 14, 14, 4, 50, 'O1-03', '[{"attr":"Size","value":"A4"}]',
      ],
    ] as const;

    for (const p of demoProducts) {
      prodStmt.run(
        p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], p[8], p[9], p[10], p[11],
        p[12], p[13], p[14], p[15], p[16], p[17], p[18], p[19], p[20], p[21], now, now,
      );
    }
  }

  const khwCustomers = db
    .prepare(`SELECT COUNT(*) AS cnt FROM customers WHERE account_id = 'acc-alkhwarizmi'`)
    .get() as { cnt: number };
  if (khwCustomers.cnt === 0) {
    const custStmt = db.prepare(
      `INSERT INTO customers (id, account_id, code, full_name, phone, email, address, customer_group, preferred_payment_method, discount_percent, loyalty_points, account_balance, credit_limit, notes, is_demo, created_at)
       VALUES (?, 'acc-alkhwarizmi', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    );
    custStmt.run('cust-1', 'AK-C-001', 'مريم حسام الدين', '01012345678', 'mariam@example.com', 'الزمالك، القاهرة', 'vip', 'card', 5, 15000, 0, 2000, 'عميلة دائمة لقسم الفنون والكتب (بيانات تجريبية)', now);
    custStmt.run('cust-2', 'AK-C-002', 'يوسف كريم نصار', '01198765432', 'youssef@example.com', 'المعادي، القاهرة', 'retail', 'cash', 0, 5000, 180, 1000, 'رصيد آجل معتمد من المالك (بيانات تجريبية)', now);
  }

  seedAccountSettings('acc-alkhwarizmi', {
    nameAr: 'مكتبة الخوارزمي',
    nameEn: 'Al-Khwarizmi Bookstore & Stationery',
    branchAddress: '18 شارع طلعت حرب، وسط البلد، القاهرة',
    phone: '+20 2 2392 4810',
  });

  const khwNotifs = db
    .prepare(`SELECT COUNT(*) AS cnt FROM notifications WHERE account_id = 'acc-alkhwarizmi'`)
    .get() as { cnt: number };
  if (khwNotifs.cnt === 0) {
    const nStmt = db.prepare(
      `INSERT INTO notifications (id, account_id, target_role, title_ar, title_en, message_ar, message_en, severity, is_read, link_tab, created_at)
       VALUES (?, 'acc-alkhwarizmi', ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    );
    nStmt.run('notif-1', 'owner', 'نفاد مخزون منتج', 'Product Out of Stock', 'دباسة مكتبية معدنية ثقيلة (AK-OFF-008) وصلت للرصيد صفر.', 'Heavy-Duty Metal Desk Stapler (AK-OFF-008) is out of stock (0 remaining).', 'critical', 'inventory', now);
    nStmt.run('notif-2', 'owner', 'تنبيه انخفاض المخزون', 'Low Stock Alert', 'طقم أقلام جيل يابانية (AK-PEN-006) به 4 عبوات فقط (الحد الأدنى 8).', 'Japanese Gel Ink Pen Set (AK-PEN-006) has only 4 packs left (min 8).', 'warning', 'inventory', now);
  }

  // 2. Seed Dr. Phone Client Account (Tenant #2 — Blue, Black & White Brand Theme)
  db.prepare(
    `INSERT OR IGNORE INTO accounts (id, code, name_ar, name_en, industry, tagline_ar, tagline_en, logo_url, theme_json, is_active, is_demo, created_at)
     VALUES ('acc-drphone', 'ACC-DRP', 'دكتور فون', 'Dr. Phone', 'Mobile Devices & Repairs',
             'براند أجهزة محمولة وصيانة · أزرق وأسود وأبيض', 'Mobile Devices & Repair Store · Blue, Black & White',
             '', ?, 1, 1, ?)`,
  ).run(JSON.stringify(DR_PHONE_BRAND_THEME), now);
  seedDefaultJobRolesForAccount('acc-drphone', 'DRP');

  const drpBranches = db
    .prepare(`SELECT COUNT(*) AS cnt FROM branches WHERE account_id = 'acc-drphone'`)
    .get() as { cnt: number };
  if (drpBranches.cnt === 0) {
    db.prepare(
      `INSERT INTO branches (id, account_id, name_ar, name_en, address, phone, is_active, created_at) VALUES (?, 'acc-drphone', ?, ?, ?, ?, 1, ?)`,
    ).run('br-drp-main', 'دكتور فون — فرع مدينة نصر', 'Dr. Phone — Nasr City Branch', '95 Abbas El-Akkad St, Nasr City, Cairo', '+20 2 2274 9910', now);
    db.prepare(`INSERT OR IGNORE INTO warehouses (id, account_id, branch_id, name_ar, name_en, is_default) VALUES (?, 'acc-drphone', 'br-drp-main', 'مخزن قطع الغيار والإكسسوار', 'Parts & Accessories Warehouse', 1)`).run('wh-drp-main');
  }

  const drpRegisters = db
    .prepare(`SELECT COUNT(*) AS cnt FROM registers WHERE account_id = 'acc-drphone'`)
    .get() as { cnt: number };
  if (drpRegisters.cnt === 0) {
    db.prepare(
      `INSERT OR IGNORE INTO registers (id, account_id, branch_id, name_ar, name_en, is_active) VALUES (?, 'acc-drphone', 'br-drp-main', 'كاشير دكتور فون 1', 'Dr. Phone Register 1', 1)`,
    ).run('reg-drp-1');
  }

  const drpCats = db
    .prepare(`SELECT COUNT(*) AS cnt FROM categories WHERE account_id = 'acc-drphone'`)
    .get() as { cnt: number };
  if (drpCats.cnt === 0) {
    const stmt = db.prepare(`INSERT INTO categories (id, account_id, name_ar, name_en, parent_id, sort_order) VALUES (?, 'acc-drphone', ?, ?, NULL, ?)`);
    stmt.run('cat-drp-chargers', 'شواحن وكابلات', 'Chargers & Cables', 1);
    stmt.run('cat-drp-cases', 'جرابات وحماية شاشة', 'Cases & Screen Protectors', 2);
    stmt.run('cat-drp-parts', 'قطع غيار وصيانة', 'Replacement Parts & Repairs', 3);
    stmt.run('cat-drp-audio', 'سماعات وصوتيات', 'Audio & Earbuds', 4);
  }

  const drpSuppliers = db
    .prepare(`SELECT COUNT(*) AS cnt FROM suppliers WHERE account_id = 'acc-drphone'`)
    .get() as { cnt: number };
  if (drpSuppliers.cnt === 0) {
    db.prepare(
      `INSERT INTO suppliers (id, account_id, name, contact_person, phone, email, address, tax_id, payment_terms, balance, notes, is_demo, created_at)
       VALUES ('sup-drp-1', 'acc-drphone', 'تكنو لاين للتوزيع — العتبة', 'م. كريم عادل', '+20 102 334 5511', 'supply@technoline.example', 'شارع عبد العزيز، القاهرة', '512-409-118', 'نقدي / 15 يوم', 0, 'مورد إكسسوارات وقطع غيار الموبايل', 1, ?)`,
    ).run(now);
  }

  const drpProducts = db
    .prepare(`SELECT COUNT(*) AS cnt FROM products WHERE account_id = 'acc-drphone'`)
    .get() as { cnt: number };
  if (drpProducts.cnt === 0) {
    const prodStmt = db.prepare(
      `INSERT INTO products (
        id, account_id, sku, barcode, secondary_barcodes_json, name_ar, name_en, category_id, brand,
        description_ar, description_en, image_url, supplier_id, purchase_cost, selling_price,
        wholesale_price, unit, tax_rate, stock_qty, min_stock, max_stock, shelf_location,
        variants_json, status, is_archived, is_demo, created_at, updated_at
      ) VALUES (?, 'acc-drphone', ?, ?, '[]', ?, ?, ?, ?, ?, ?, '', 'sup-drp-1', ?, ?, ?, 'piece', 14, ?, 4, 80, ?, ?, 'active', 0, 1, ?, ?)`,
    );

    prodStmt.run(
      'prd-drp-1', 'DRP-CHG-001', '6229001000115',
      'شاحن GaN سريع 65 واط — منفذين Type-C', '65W GaN Dual Type-C Fast Charger',
      'cat-drp-chargers', 'Dr. Phone Pro',
      'شاحن سريع بتقنية GaN يدعم شحن الهواتف واللابتوب بأمان حراري', 'Compact 65W GaN PD fast charger with thermal guard',
      480, 750, 660, 24, 'R1-A1', '[{"attr":"Power","value":"65W PD"}]', now, now,
    );
    prodStmt.run(
      'prd-drp-2', 'DRP-CAS-002', '6229001000221',
      'جراب MagSafe مقاوم للصدمات — شفاف/أزرق', 'Shockproof MagSafe Armor Case — Blue/Clear',
      'cat-drp-cases', 'Dr. Phone Shield',
      'حماية مزدوجة للحواف مع حلقة مغناطيسية قوية للشحن اللاسلكي', 'Dual-layer shockproof frame with strong magnetic ring',
      160, 320, 270, 35, 'R1-B2', '[{"attr":"Size","value":"6.7 inch (Pro Max)"},{"attr":"Color","value":"Cobalt Blue"}]', now, now,
    );
    prodStmt.run(
      'prd-drp-3', 'DRP-SCR-003', '6229001000337',
      'اسكرينة زجاج خصوصية Privacy 9H', '9H Privacy Tempered Glass Protector',
      'cat-drp-cases', 'Dr. Phone Glass',
      'زجاج حماية ضد الكسر والتجسس بزاوية رؤية 28 درجة', 'Anti-spy tempered screen protector with installation frame',
      75, 180, 140, 42, 'R1-C1', '[{"attr":"Size","value":"6.1 / 6.7 inch"}]', now, now,
    );
    prodStmt.run(
      'prd-drp-4', 'DRP-PRT-004', '6229001000443',
      'بطارية أصلية مع تركيب — سلسلة iPhone 14/15', 'OEM Replacement Battery + Service — iPhone 14/15',
      'cat-drp-parts', 'Dr. Phone Lab',
      'بطارية بسعة 100% معتمدة مع ضمان 6 شهور من دكتور فون', 'Certified 100% health battery replacement with 6-month warranty',
      950, 1650, 1450, 8, 'LAB-01', '[{"attr":"Model","value":"Pro / Pro Max"}]', now, now,
    );
    prodStmt.run(
      'prd-drp-5', 'DRP-AUD-005', '6229001000559',
      'سماعة بلوتوث عازلة للضوضاء ANC', 'Active Noise Cancelling Wireless Earbuds',
      'cat-drp-audio', 'Dr. Phone Sound',
      'بطارية حتى 30 ساعة مع شحن سريع Type-C وعزل ضوضاء ذكي', '30h ANC wireless earbuds with USB-C fast charge',
      690, 1150, 980, 14, 'R2-A3', '[{"attr":"Color","value":"Obsidian Black"}]', now, now,
    );
  }

  const drpCusts = db
    .prepare(`SELECT COUNT(*) AS cnt FROM customers WHERE account_id = 'acc-drphone'`)
    .get() as { cnt: number };
  if (drpCusts.cnt === 0) {
    db.prepare(
      `INSERT INTO customers (id, account_id, code, full_name, phone, email, address, customer_group, preferred_payment_method, discount_percent, loyalty_points, account_balance, credit_limit, notes, is_demo, created_at)
       VALUES ('cust-drp-1', 'acc-drphone', 'DRP-C-1001', 'عمر شريف المنصوري', '01066554433', 'omar.drp@example.com', 'مدينة نصر، القاهرة', 'vip', 'card', 5, 22000, 0, 3000, 'عميل صيانة وإكسسوارات دائم', 1, ?)`,
    ).run(now);
  }

  seedAccountSettings('acc-drphone', {
    nameAr: 'دكتور فون',
    nameEn: 'Dr. Phone — Mobile & Repair',
    branchAddress: '95 شارع عباس العقاد، مدينة نصر، القاهرة',
    phone: '+20 2 2274 9910',
  });

  // 3. Seed MAS Bookstore Client Account (Tenant #3 — Blue Primary & Red Accent Theme)
  db.prepare(
    `INSERT OR IGNORE INTO accounts (id, code, name_ar, name_en, industry, tagline_ar, tagline_en, logo_url, theme_json, is_active, is_demo, created_at)
     VALUES ('acc-mas', 'ACC-MAS', 'مكتبة ماس (م أ س)', 'MAS Bookstore (M.A.S)', 'Bookstore & Stationery',
             'مكتبة ماس (م أ س) للكتب والأدوات المكتبية · أزرق أساسي وأحمر', 'MAS Bookstore & Stationery (M.A.S) · Blue Primary & Red',
             '', ?, 1, 1, ?)`,
  ).run(JSON.stringify(MAS_BRAND_THEME), now);
  seedDefaultJobRolesForAccount('acc-mas', 'MAS');

  const masBranches = db
    .prepare(`SELECT COUNT(*) AS cnt FROM branches WHERE account_id = 'acc-mas'`)
    .get() as { cnt: number };
  if (masBranches.cnt === 0) {
    db.prepare(
      `INSERT INTO branches (id, account_id, name_ar, name_en, address, phone, is_active, created_at) VALUES (?, 'acc-mas', ?, ?, ?, ?, 1, ?)`,
    ).run('br-mas-main', 'مكتبة ماس — الفرع الرئيسي', 'MAS Bookstore — Main Branch', 'شارع التحرير، الدقي، الجيزة', '+20 2 3761 4420', now);
    db.prepare(`INSERT OR IGNORE INTO warehouses (id, account_id, branch_id, name_ar, name_en, is_default) VALUES (?, 'acc-mas', 'br-mas-main', 'المخزن الرئيسي — مكتبة ماس', 'MAS Main Warehouse', 1)`).run('wh-mas-main');
  }

  const masRegisters = db
    .prepare(`SELECT COUNT(*) AS cnt FROM registers WHERE account_id = 'acc-mas'`)
    .get() as { cnt: number };
  if (masRegisters.cnt === 0) {
    db.prepare(
      `INSERT OR IGNORE INTO registers (id, account_id, branch_id, name_ar, name_en, is_active) VALUES (?, 'acc-mas', 'br-mas-main', 'كاشير مكتبة ماس 1', 'MAS Register 1', 1)`,
    ).run('reg-mas-1');
  }

  const masCats = db
    .prepare(`SELECT COUNT(*) AS cnt FROM categories WHERE account_id = 'acc-mas'`)
    .get() as { cnt: number };
  if (masCats.cnt === 0) {
    const stmt = db.prepare(`INSERT INTO categories (id, account_id, name_ar, name_en, parent_id, sort_order) VALUES (?, 'acc-mas', ?, ?, NULL, ?)`);
    stmt.run('cat-mas-books', 'كتب ومراجع', 'Books & Literature', 1);
    stmt.run('cat-mas-pens', 'أقلام ومستلزمات كتابة', 'Pens & Writing', 2);
    stmt.run('cat-mas-notebooks', 'دفاتر وكراسات', 'Notebooks & Pads', 3);
    stmt.run('cat-mas-school', 'أدوات مدرسية ومكتبية', 'School & Office Supplies', 4);
    stmt.run('cat-mas-art', 'أدوات رسم وفنون', 'Art & Drawing Supplies', 5);
  }

  const masSuppliers = db
    .prepare(`SELECT COUNT(*) AS cnt FROM suppliers WHERE account_id = 'acc-mas'`)
    .get() as { cnt: number };
  if (masSuppliers.cnt === 0) {
    db.prepare(
      `INSERT INTO suppliers (id, account_id, name, contact_person, phone, email, address, tax_id, payment_terms, balance, notes, is_demo, created_at)
       VALUES ('sup-mas-1', 'acc-mas', 'دار المعارف والفجالة للتوزيع', 'أ. حسام الدين فؤاد', '+20 101 882 4400', 'orders@mas-supply.example', 'الفجالة، القاهرة', '608-331-904', 'آجل 30 يوم', 0, 'مورد الكتب والأدوات المكتبية لمكتبة ماس (بيانات تجريبية)', 1, ?)`,
    ).run(now);
  }

  const masProducts = db
    .prepare(`SELECT COUNT(*) AS cnt FROM products WHERE account_id = 'acc-mas'`)
    .get() as { cnt: number };
  if (masProducts.cnt === 0) {
    const prodStmt = db.prepare(
      `INSERT INTO products (
        id, account_id, sku, barcode, secondary_barcodes_json, name_ar, name_en, category_id, brand,
        description_ar, description_en, image_url, supplier_id, purchase_cost, selling_price,
        wholesale_price, unit, tax_rate, stock_qty, min_stock, max_stock, shelf_location,
        variants_json, status, is_archived, is_demo, created_at, updated_at
      ) VALUES (?, 'acc-mas', ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, 'sup-mas-1', ?, ?, ?, ?, ?, ?, 5, 120, ?, ?, 'active', 0, 1, ?, ?)`,
    );

    prodStmt.run(
      'prd-mas-1', 'MAS-NBK-001', '6228001000114',
      'دفتر سلك جامعي مكتبة ماس A4 — 200 ورقة', 'MAS Spiral University Notebook A4 — 200 Sheets',
      'cat-mas-notebooks', 'MAS Edition',
      'دفتر مسطر بغلاف مقوى أزرق وأحمر مناسب للجامعة والمذاكرة', 'Hardcover ruled spiral notebook in MAS signature edition',
      '/src/assets/images/product_parchment_notebook_1796583739222.jpg',
      65, 110, 92, 'piece', 14, 48, 'M1-A1', '[{"attr":"Size","value":"A4 / 200 Sheets"}]', now, now,
    );
    prodStmt.run(
      'prd-mas-2', 'MAS-PEN-002', '6228001000220',
      'طقم أقلام جاف احترافية (أزرق + أحمر + أسود) — 12 قلم', 'Pro Ballpoint Pen Pack (Blue, Red, Black) — 12 pcs',
      'cat-mas-pens', 'MAS Write',
      'أقلام كتابة ناعمة سن 0.7 مم للاستخدام المكتبي والمدرسي', 'Smooth 0.7mm ballpoint pens for school and office',
      '/src/assets/images/product_fountain_pen_1796583739150.jpg',
      45, 80, 68, 'pack', 14, 60, 'M1-B2', '[{"attr":"Tip","value":"0.7mm"}]', now, now,
    );
    prodStmt.run(
      'prd-mas-3', 'MAS-BK-003', '9789770941008',
      'موسوعة الفيزياء والرياضيات التطبيقية — طبعة مجلدة', 'Applied Physics & Mathematics Compendium — Hardcover',
      'cat-mas-books', 'دار ماس للنشر',
      'مرجع علمي شامل لطلاب الجامعات والثانوية', 'Comprehensive science & math academic reference',
      '/src/assets/images/product_arabic_books_1796583739223.jpg',
      175, 290, 250, 'piece', 0, 22, 'M2-A1', '[]', now, now,
    );
    prodStmt.run(
      'prd-mas-4', 'MAS-PAP-004', '6228001000442',
      'رزمة ورق طباعة A4 — 80 جم (500 ورقة)', 'A4 Copy & Print Paper — 80gsm (500 Sheets)',
      'cat-mas-school', 'MAS Paper',
      'ورق أبيض عالي الجودة لماكينات التصوير والطابعات', 'High-brightness multipurpose printing paper',
      '',
      145, 195, 175, 'ream', 14, 40, 'M3-A1', '[{"attr":"Size","value":"A4"}]', now, now,
    );
    prodStmt.run(
      'prd-mas-5', 'MAS-ART-005', '6228001000558',
      'طقم ألوان أكريليك وفرش رسم — 12 أنبوب', 'Acrylic Paint & Brush Set — 12 Tubes',
      'cat-mas-art', 'MAS Studio',
      'ألوان أكريليك زاهية سريعة الجفاف للمشاريع الفنية', 'Vibrant fast-drying acrylic colors for art students',
      '/src/assets/images/product_art_palette_1796583739871.jpg',
      140, 240, 205, 'set', 14, 15, 'M2-C1', '[]', now, now,
    );
    prodStmt.run(
      'prd-mas-6', 'MAS-SCH-006', '6228001000664',
      'آلة حاسبة علمية متقدمة 240 وظيفة', 'Scientific Calculator — 240 Functions',
      'cat-mas-school', 'MAS Tech',
      'معتمدة للامتحانات الهندسية والثانوية العامة', 'Dual-line display scientific calculator for students',
      '',
      220, 360, 315, 'piece', 14, 18, 'M1-C3', '[]', now, now,
    );
  }

  const masCusts = db
    .prepare(`SELECT COUNT(*) AS cnt FROM customers WHERE account_id = 'acc-mas'`)
    .get() as { cnt: number };
  if (masCusts.cnt === 0) {
    db.prepare(
      `INSERT INTO customers (id, account_id, code, full_name, phone, email, address, customer_group, preferred_payment_method, discount_percent, loyalty_points, account_balance, credit_limit, notes, is_demo, created_at)
       VALUES ('cust-mas-1', 'acc-mas', 'MAS-C-1001', 'سارة محمود الألفي', '01099887766', 'sara.mas@example.com', 'الدقي، الجيزة', 'vip', 'card', 5, 12000, 0, 2000, 'عميلة دائمة لمكتبة ماس (بيانات تجريبية)', 1, ?)`,
    ).run(now);
  }

  seedAccountSettings('acc-mas', {
    nameAr: 'مكتبة ماس (م أ س)',
    nameEn: 'MAS Bookstore (M.A.S)',
    branchAddress: 'شارع التحرير، الدقي، الجيزة',
    phone: '+20 2 3761 4420',
  });

  const masNotifs = db
    .prepare(`SELECT COUNT(*) AS cnt FROM notifications WHERE account_id = 'acc-mas'`)
    .get() as { cnt: number };
  if (masNotifs.cnt === 0) {
    db.prepare(
      `INSERT INTO notifications (id, account_id, target_role, title_ar, title_en, message_ar, message_en, severity, is_read, link_tab, created_at)
       VALUES ('notif-mas-1', 'acc-mas', 'owner', 'تم تجهيز حساب مكتبة ماس (م أ س)', 'MAS Bookstore (M.A.S) Workspace Ready', 'الحساب مهيأ بألوانه الزرقاء والحمراء وكتالوج الكتب والأدوات المكتبية.', 'Workspace initialized with Blue & Red brand theme and bookstore catalog.', 'info', 0, 'products', ?)`,
    ).run(now);
  }
}

/**
 * Seeds sample historical sales and POs once an owner ID exists so foreign keys are valid.
 * Clearly flagged with is_demo = 1 so reports and UI identify demo data transparently.
 */
export function seedDemoTransactionsForOwner(ownerId: string, accountId = 'acc-alkhwarizmi'): void {
  const existingSales = db
    .prepare(`SELECT COUNT(*) AS cnt FROM sales WHERE account_id = ?`)
    .get(accountId) as { cnt: number };
  if (existingSales.cnt > 0) return;

  const now = new Date();
  const oneHourAgo = new Date(now.getTime() - 3600 * 1000).toISOString();
  const yesterday = new Date(now.getTime() - 86400 * 1000).toISOString();

  if (accountId === 'acc-mas') {
    db.prepare(
      `INSERT INTO sales (
        id, account_id, invoice_number, client_tx_id, branch_id, register_id, shift_id, cashier_id, customer_id,
        status, subtotal, discount_amount, tax_amount, total_amount, cost_total, paid_amount, change_due,
        payment_methods_json, notes, is_offline_synced, is_demo, created_at
      ) VALUES (?, 'acc-mas', 'MAS-DEMO-0001', 'demo-mas-tx-1', 'br-mas-main', 'reg-mas-1', NULL, ?, 'cust-mas-1', 'completed', 400, 0, 0, 400, 240, 400, 0, ?, 'فاتورة تجريبية مكتبة ماس (م أ س)', 0, 1, ?)`,
    ).run('sale-mas-demo-1', ownerId, JSON.stringify([{ method: 'cash', amount: 400 }]), oneHourAgo);

    db.prepare(
      `INSERT INTO sale_items (id, sale_id, product_id, product_name_ar, product_name_en, sku, barcode, quantity, returned_qty, unit_price, unit_cost, discount_amount, tax_amount, line_total)
       VALUES ('si-mas-1', 'sale-mas-demo-1', 'prd-mas-1', 'دفتر سلك جامعي مكتبة ماس A4 — 200 ورقة', 'MAS Spiral University Notebook A4 — 200 Sheets', 'MAS-NBK-001', '6228001000114', 1, 0, 110, 65, 0, 0, 110)`,
    ).run();
    db.prepare(
      `INSERT INTO sale_items (id, sale_id, product_id, product_name_ar, product_name_en, sku, barcode, quantity, returned_qty, unit_price, unit_cost, discount_amount, tax_amount, line_total)
       VALUES ('si-mas-2', 'sale-mas-demo-1', 'prd-mas-3', 'موسوعة الفيزياء والرياضيات التطبيقية — طبعة مجلدة', 'Applied Physics & Mathematics Compendium — Hardcover', 'MAS-BK-003', '9789770941008', 1, 0, 290, 175, 0, 0, 290)`,
    ).run();
    return;
  }

  if (accountId === 'acc-drphone') {
    db.prepare(
      `INSERT INTO sales (
        id, account_id, invoice_number, client_tx_id, branch_id, register_id, shift_id, cashier_id, customer_id,
        status, subtotal, discount_amount, tax_amount, total_amount, cost_total, paid_amount, change_due,
        payment_methods_json, notes, is_offline_synced, is_demo, created_at
      ) VALUES (?, 'acc-drphone', 'DRP-DEMO-0001', 'demo-drp-tx-1', 'br-drp-main', 'reg-drp-1', NULL, ?, 'cust-drp-1', 'completed', 930, 0, 0, 930, 555, 930, 0, ?, 'فاتورة تجريبية دكتور فون', 0, 1, ?)`,
    ).run('sale-drp-demo-1', ownerId, JSON.stringify([{ method: 'card', amount: 930 }]), oneHourAgo);

    db.prepare(
      `INSERT INTO sale_items (id, sale_id, product_id, product_name_ar, product_name_en, sku, barcode, quantity, returned_qty, unit_price, unit_cost, discount_amount, tax_amount, line_total)
       VALUES ('si-drp-1', 'sale-drp-demo-1', 'prd-drp-1', 'شاحن GaN سريع 65 واط — منفذين Type-C', '65W GaN Dual Type-C Fast Charger', 'DRP-CHG-001', '6229001000115', 1, 0, 750, 480, 0, 0, 750)`,
    ).run();
    db.prepare(
      `INSERT INTO sale_items (id, sale_id, product_id, product_name_ar, product_name_en, sku, barcode, quantity, returned_qty, unit_price, unit_cost, discount_amount, tax_amount, line_total)
       VALUES ('si-drp-2', 'sale-drp-demo-1', 'prd-drp-3', 'اسكرينة زجاج خصوصية Privacy 9H', '9H Privacy Tempered Glass Protector', 'DRP-SCR-003', '6229001000337', 1, 0, 180, 75, 0, 0, 180)`,
    ).run();
    return;
  }

  db.prepare(
    `INSERT INTO sales (
      id, account_id, invoice_number, client_tx_id, branch_id, register_id, shift_id, cashier_id, customer_id,
      status, subtotal, discount_amount, tax_amount, total_amount, cost_total, paid_amount, change_due,
      payment_methods_json, notes, is_offline_synced, is_demo, created_at
    ) VALUES (?, 'acc-alkhwarizmi', ?, ?, 'br-main', 'reg-1', NULL, ?, 'cust-1', 'completed', 510, 0, 0, 510, 305, 510, 0, ?, 'فاتورة تجريبية', 0, 1, ?)`,
  ).run('sale-demo-1', 'AK-DEMO-0001', 'demo-tx-1', ownerId, JSON.stringify([{ method: 'cash', amount: 510 }]), oneHourAgo);

  db.prepare(
    `INSERT INTO sale_items (id, sale_id, product_id, product_name_ar, product_name_en, sku, barcode, quantity, returned_qty, unit_price, unit_cost, discount_amount, tax_amount, line_total)
     VALUES (?, 'sale-demo-1', 'prd-1', 'قلم حبر سائل نحاسي عنابي — سن رفيع', 'Burgundy Brass Fountain Pen — Fine Nib', 'AK-PEN-001', '6221007000112', 1, 0, 345, 210, 0, 0, 345)`,
  ).run('si-demo-1');
  db.prepare(
    `INSERT INTO sale_items (id, sale_id, product_id, product_name_ar, product_name_en, sku, barcode, quantity, returned_qty, unit_price, unit_cost, discount_amount, tax_amount, line_total)
     VALUES (?, 'sale-demo-1', 'prd-2', 'دفتر كتان مخيط ورق كريمي — A5 (192 صفحة)', 'Stitched Linen Hardcover Notebook — A5 Cream Paper', 'AK-NBK-002', '6221007000228', 1, 0, 165, 95, 0, 0, 165)`,
  ).run('si-demo-2');

  db.prepare(
    `INSERT INTO sales (
      id, account_id, invoice_number, client_tx_id, branch_id, register_id, shift_id, cashier_id, customer_id,
      status, subtotal, discount_amount, tax_amount, total_amount, cost_total, paid_amount, change_due,
      payment_methods_json, notes, is_offline_synced, is_demo, created_at
    ) VALUES (?, 'acc-alkhwarizmi', ?, ?, 'br-main', 'reg-1', NULL, ?, 'cust-2', 'completed', 620, 0, 0, 620, 390, 620, 0, ?, 'فاتورة تجريبية', 0, 1, ?)`,
  ).run('sale-demo-2', 'AK-DEMO-0002', 'demo-tx-2', ownerId, JSON.stringify([{ method: 'card', amount: 620 }]), yesterday);

  db.prepare(
    `INSERT INTO sale_items (id, sale_id, product_id, product_name_ar, product_name_en, sku, barcode, quantity, returned_qty, unit_price, unit_cost, discount_amount, tax_amount, line_total)
     VALUES (?, 'sale-demo-2', 'prd-3', 'علبة ألوان مائية خشبية احترافية 12 لون', 'Artisan Wooden Watercolor Pan Set — 12 Shades', 'AK-ART-003', '6221007000334', 1, 0, 620, 390, 0, 0, 620)`,
  ).run('si-demo-3');

  db.prepare(
    `INSERT INTO purchase_orders (id, account_id, po_number, supplier_id, branch_id, status, subtotal, discount_amount, tax_amount, total_amount, paid_amount, notes, created_by, approved_by, created_at)
     VALUES ('po-demo-1', 'acc-alkhwarizmi', 'PO-2026-001', 'sup-1', 'br-main', 'approved', 2150, 0, 0, 2150, 0, 'طلب توريد تجريبي جاهز للاستلام', ?, ?, ?)`,
  ).run(ownerId, ownerId, yesterday);

  db.prepare(
    `INSERT INTO purchase_order_items (id, po_id, product_id, ordered_qty, received_qty, unit_cost, line_total)
     VALUES ('poi-demo-1', 'po-demo-1', 'prd-8', 10, 0, 85, 850)`,
  ).run();
  db.prepare(
    `INSERT INTO purchase_order_items (id, po_id, product_id, ordered_qty, received_qty, unit_cost, line_total)
     VALUES ('poi-demo-2', 'po-demo-1', 'prd-6', 20, 0, 65, 1300)`,
  ).run();

  db.prepare(
    `INSERT INTO expenses (id, account_id, category, amount, expense_date, payment_method, description, user_id, status, shift_id, is_demo, created_at)
     VALUES ('exp-demo-1', 'acc-alkhwarizmi', 'utilities', 450, ?, 'cash', 'فاتورة إنترنت وكهرباء الفرع (بيانات تجريبية)', ?, 'approved', NULL, 1, ?)`,
  ).run(yesterday.slice(0, 10), ownerId, yesterday);
}
