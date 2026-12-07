import type { BrandThemeConfig } from '../lib/brandTheme';
import type { UserRole } from '../lib/rbac';
import type { ScannerConfig } from '../lib/barcodeEngine';

export type AppLanguage = 'ar' | 'en';

export interface AccountProfile {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  industry: string;
  taglineAr: string;
  taglineEn: string;
  logoUrl: string;
  theme: BrandThemeConfig;
  isActive: boolean;
  isDemo: boolean;
  needsOwnerSetup?: boolean;
}

export interface JobRoleRecord {
  id: string;
  accountId: string;
  jobCode: string;
  titleAr: string;
  titleEn: string;
  baseRole: Exclude<UserRole, 'customer'>;
  permissions: string[];
  maxDiscountPercent: number;
  isActive: boolean;
  staffCount?: number;
  createdAt?: string;
}

export interface UserProfile {
  id: string;
  accountId: string;
  accountCode: string;
  accountNameAr: string;
  accountNameEn: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  jobId: string | null;
  jobCode: string;
  jobTitleAr: string;
  jobTitleEn: string;
  permissions: string[];
  maxDiscountPercent: number;
  branchId: string | null;
  registerId: string | null;
  isActive: boolean;
  isProtectedOwner: boolean;
}

export interface Category {
  id: string;
  name_ar: string;
  name_en: string;
  parent_id: string | null;
  sort_order: number;
}

export interface Product {
  id: string;
  sku: string;
  barcode: string;
  secondary_barcodes: string[];
  name_ar: string;
  name_en: string;
  category_id: string | null;
  category_name_ar?: string;
  category_name_en?: string;
  brand: string;
  description_ar: string;
  description_en: string;
  image_url: string;
  supplier_id: string | null;
  supplier_name?: string;
  purchase_cost: number;
  selling_price: number;
  wholesale_price: number;
  unit: string;
  tax_rate: number;
  stock_qty: number;
  min_stock: number;
  max_stock: number;
  shelf_location: string;
  variants: Array<{ attr: string; value: string }>;
  status: 'active' | 'inactive';
  is_archived: number;
  is_demo: number;
}

export interface Customer {
  id: string;
  code: string;
  full_name: string;
  phone: string;
  email: string;
  address: string;
  customer_group: string;
  preferred_payment_method: string;
  discount_percent: number;
  loyalty_points: number;
  account_balance: number;
  credit_limit: number;
  notes: string;
  is_demo: number;
}

export interface Supplier {
  id: string;
  name: string;
  contact_person: string;
  phone: string;
  email: string;
  address: string;
  tax_id: string;
  payment_terms: string;
  balance: number;
  notes: string;
}

export interface CashShift {
  id: string;
  register_id: string;
  branch_id: string;
  user_id: string;
  cashier_name?: string;
  register_name_ar?: string;
  register_name_en?: string;
  status: 'open' | 'closed';
  opening_cash: number;
  expected_cash: number;
  actual_cash: number | null;
  cash_difference: number | null;
  discrepancy_reason: string;
  opened_at: string;
  closed_at: string | null;
}

export interface SaleItemRecord {
  id: string;
  product_id: string;
  product_name_ar: string;
  product_name_en: string;
  sku: string;
  barcode: string;
  quantity: number;
  returned_qty: number;
  unit_price: number;
  unit_cost: number;
  discount_amount: number;
  tax_amount: number;
  line_total: number;
}

export interface SaleRecord {
  id: string;
  invoice_number: string;
  client_tx_id?: string;
  branch_id: string;
  register_id: string;
  shift_id: string | null;
  cashier_id: string;
  cashier_name?: string;
  customer_id: string | null;
  customer_name?: string;
  customer_code?: string;
  customer_preferred_payment_method?: string;
  customer_loyalty_points?: number;
  coins_earned?: number;
  coins_redeemed?: number;
  status: string;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  cost_total: number;
  paid_amount: number;
  change_due: number;
  payment_methods: Array<{ method: string; amount: number; reference?: string }>;
  notes: string;
  is_offline_synced: number;
  is_demo: number;
  created_at: string;
  items: SaleItemRecord[];
}

export interface SystemMeta {
  account?: AccountProfile | null;
  branches: Array<{ id: string; name_ar: string; name_en: string; address: string; phone: string }>;
  warehouses: Array<{ id: string; branch_id: string; name_ar: string; name_en: string }>;
  registers: Array<{ id: string; branch_id: string; name_ar: string; name_en: string }>;
  categories: Category[];
  settings: {
    business: {
      nameAr: string;
      nameEn: string;
      branchAddress: string;
      phone: string;
      taxRegistrationNumber: string;
      currency: string;
      timezone: string;
      dateFormat: string;
      defaultTaxRate: number;
      taxInclusive: boolean;
      loyaltyPointsPerEgp: number;
      coinsEarnedPerEgp?: number;
      coinsPerOneEgp?: number;
    };
    scanner: ScannerConfig;
    receipt: {
      defaultPaperSize: '58mm' | '80mm' | 'a4';
      showLogo: boolean;
      showQr: boolean;
      isLegalTaxInvoice: boolean;
      returnPolicyAr: string;
      returnPolicyEn: string;
    };
    stockPolicy: {
      allowNegativeStock: boolean;
      reserveHeldStock: boolean;
      lowStockAlertEnabled: boolean;
    };
    paymentMethods: Array<{ id: string; nameAr: string; nameEn: string; enabled: boolean }>;
  };
}
