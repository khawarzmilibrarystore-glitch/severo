export interface CompetitorEntry {
  name: string;
  tier: string;
  pricingVerified: string;
  egpNotes: string;
  strengths: string[];
  limitationsForEgyptStationery: string[];
  sourceUrl: string;
}

export interface FeatureMatrixRow {
  featureAr: string;
  featureEn: string;
  square: 'verified' | 'paid_addon' | 'not_verified' | 'na';
  shopify: 'verified' | 'paid_addon' | 'not_verified' | 'na';
  lightspeed: 'verified' | 'paid_addon' | 'not_verified' | 'na';
  loyverse: 'verified' | 'paid_addon' | 'not_verified' | 'na';
  odoo: 'verified' | 'paid_addon' | 'not_verified' | 'na';
  poster: 'verified' | 'paid_addon' | 'not_verified' | 'na';
  zoho: 'verified' | 'paid_addon' | 'not_verified' | 'na';
  alkhwarizmi: 'verified';
}

export const RESEARCH_DATE = '2026-12-06';

export const COMPETITORS: CompetitorEntry[] = [
  {
    name: 'Square POS',
    tier: 'SMB & Single/Multi-Store Retail',
    pricingVerified: 'Free base software ($0/mo); Square Plus for Retail ~$49–$60/location/mo; in-person processing ~2.5%–2.6% + 15¢.',
    egpNotes: 'Payment processing & Square hardware are unavailable natively in Egypt.',
    strengths: ['Fast checkout UI', 'Zero-friction onboarding', 'Limited offline card queue (up to 24h)'],
    limitationsForEgyptStationery: ['No native Egyptian Pound / Arabic RTL localization', 'Advanced POs & multi-location require Plus tier'],
    sourceUrl: 'https://squareup.com/us/en/point-of-sale/retail',
  },
  {
    name: 'Shopify POS',
    tier: 'Omnichannel Retail + E-commerce',
    pricingVerified: 'POS Lite included in Shopify plans ($29–$299+/mo); POS Pro adds $89/location/mo.',
    egpNotes: 'Requires USD SaaS subscription; retail barcode workflows focus on apparel/e-commerce sync.',
    strengths: ['Unified online + store inventory', 'Clean customer history', 'Broad USB/Bluetooth hardware support'],
    limitationsForEgyptStationery: ['High monthly USD cost per branch', 'Limited Arabic RTL back-office accounting'],
    sourceUrl: 'https://www.shopify.com/pos',
  },
  {
    name: 'Lightspeed Retail (X-Series)',
    tier: 'Mid-Market & Multi-Location Retail',
    pricingVerified: 'Annual contracts starting ~$89+/register/mo scaling for multi-store enterprise tiers.',
    egpNotes: 'Strong matrix variants, but complex UX and high cost for Egyptian stationery shops.',
    strengths: ['Deep matrix variants (size/color/edition)', 'Automated stock transfers', 'Purchase orders & serial tracking'],
    limitationsForEgyptStationery: ['Steep learning curve for casual cashiers', 'No native EGP/Arabic-first design'],
    sourceUrl: 'https://www.lightspeedhq.com/pos/retail/',
  },
  {
    name: 'Loyverse POS',
    tier: 'Budget Mobile/Tablet Retail',
    pricingVerified: 'Core POS free ($0); Employee Management & Advanced Inventory are paid per-employee/month add-ons.',
    egpNotes: 'Popular in MENA for simple shops; lacks deep Arabic editorial UX and rich bookstore/PO controls in free tier.',
    strengths: ['Simple tablet UI', 'CSV catalog import', 'Built-in loyalty points & offline mode'],
    limitationsForEgyptStationery: ['Employee permissions & shift controls require paid add-on', 'Basic purchasing & accounting'],
    sourceUrl: 'https://loyverse.com/',
  },
  {
    name: 'Odoo POS & Inventory',
    tier: 'Full ERP + Retail POS',
    pricingVerified: 'One App Free plan; Standard/Custom multi-app per-user monthly pricing.',
    egpNotes: 'Supports Arabic RTL, multi-barcodes, and Egyptian localization, though ERP setup is heavy.',
    strengths: ['Multiple barcodes per SKU (ISBN changes)', 'Automated PO reordering rules', 'Full accounting & variants'],
    limitationsForEgyptStationery: ['Complex UI for inexperienced cashiers', 'Requires ERP consultant to configure cleanly'],
    sourceUrl: 'https://www.odoo.com/app/point-of-sale-shop',
  },
  {
    name: 'Poster POS',
    tier: 'Cloud Tablet POS (MENA & Retail)',
    pricingVerified: 'Regional MENA pricing typically ~1,000–5,000 EGP/mo depending on plan & branches.',
    egpNotes: 'Works well with local 58mm/80mm thermal printers and USB/Bluetooth scanners in Egypt.',
    strengths: ['Offline ticket resilience', 'Excel product import', 'Lightweight cloud reporting'],
    limitationsForEgyptStationery: ['Historically hospitality-oriented', 'Less specialized for book ISBNs & complex stationery units'],
    sourceUrl: 'https://joinposter.com/',
  },
  {
    name: 'Zoho Inventory',
    tier: 'Warehouse & Order Management',
    pricingVerified: 'Free up to 50 orders/mo; Standard ~$29/mo, Professional ~$79/mo, Premium/Enterprise $129–$249+/mo.',
    egpNotes: 'Excellent composite bundles (back-to-school kits) & label generation, but not a standalone fast POS terminal.',
    strengths: ['Composite item kits', 'Custom barcode generation', 'Multi-warehouse stock valuation'],
    limitationsForEgyptStationery: ['Not a dedicated high-speed cashier terminal', 'Requires pairing with external POS'],
    sourceUrl: 'https://www.zoho.com/inventory/',
  },
];

export const FEATURE_MATRIX: FeatureMatrixRow[] = [
  { featureAr: 'واجهة عربية RTL وإنجليزية LTR كاملة', featureEn: 'Full Arabic RTL & English LTR UI', square: 'not_verified', shopify: 'not_verified', lightspeed: 'not_verified', loyverse: 'verified', odoo: 'verified', poster: 'verified', zoho: 'verified', alkhwarizmi: 'verified' },
  { featureAr: 'دعم الجنيه المصري وتنسيق فواتير 58/80 مم', featureEn: 'Native EGP & 58mm/80mm Thermal Receipts', square: 'na', shopify: 'paid_addon', lightspeed: 'verified', loyverse: 'verified', odoo: 'verified', poster: 'verified', zoho: 'na', alkhwarizmi: 'verified' },
  { featureAr: 'دعم قارئ الباركود USB/Bluetooth HID بدون إعدادات معقدة', featureEn: 'Zero-config USB/Bluetooth HID Barcode Scanner', square: 'verified', shopify: 'verified', lightspeed: 'verified', loyverse: 'verified', odoo: 'verified', poster: 'verified', zoho: 'verified', alkhwarizmi: 'verified' },
  { featureAr: 'باركودات متعددة لكل منتج (ISBN / طبعات)', featureEn: 'Multiple Barcodes per Product / ISBN', square: 'not_verified', shopify: 'not_verified', lightspeed: 'verified', loyverse: 'not_verified', odoo: 'verified', poster: 'not_verified', zoho: 'not_verified', alkhwarizmi: 'verified' },
  { featureAr: 'توليد وطباعة ملصقات باركود Code-128 داخلية', featureEn: 'Internal Code-128 Barcode Label Generation', square: 'paid_addon', shopify: 'paid_addon', lightspeed: 'verified', loyverse: 'not_verified', odoo: 'verified', poster: 'not_verified', zoho: 'verified', alkhwarizmi: 'verified' },
  { featureAr: 'صلاحيات دقيقة للموظفين واعتماد الخصومات', featureEn: 'Granular RBAC & Discount Approval Rules', square: 'paid_addon', shopify: 'paid_addon', lightspeed: 'verified', loyverse: 'paid_addon', odoo: 'verified', poster: 'verified', zoho: 'verified', alkhwarizmi: 'verified' },
  { featureAr: 'إدارة الموردين وأوامر الشراء والاستلام الجزئي', featureEn: 'Suppliers, POs & Partial Receiving', square: 'paid_addon', shopify: 'paid_addon', lightspeed: 'verified', loyverse: 'paid_addon', odoo: 'verified', poster: 'verified', zoho: 'verified', alkhwarizmi: 'verified' },
  { featureAr: 'مرتجعات ذكية (تمييز التالف عن القابل لإعادة البيع)', featureEn: 'Condition-Aware Returns (Resellable vs Damaged)', square: 'verified', shopify: 'verified', lightspeed: 'verified', loyverse: 'verified', odoo: 'verified', poster: 'not_verified', zoho: 'verified', alkhwarizmi: 'verified' },
  { featureAr: 'العمل دون إنترنت (IndexedDB) ومزامنة منع التكرار', featureEn: 'Offline Mode (IndexedDB) & Idempotent Sync', square: 'verified', shopify: 'verified', lightspeed: 'verified', loyverse: 'verified', odoo: 'verified', poster: 'verified', zoho: 'na', alkhwarizmi: 'verified' },
  { featureAr: 'هوية Severo المخصصة متعددة البراندات والألوان', featureEn: 'Severo Multi-Brand White-Label Colors & Identity', square: 'na', shopify: 'na', lightspeed: 'na', loyverse: 'na', odoo: 'na', poster: 'na', zoho: 'na', alkhwarizmi: 'verified' },
];
