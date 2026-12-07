export type UserRole = 'owner' | 'supervisor' | 'cashier' | 'customer';

export const ALL_PERMISSIONS = [
  'products.view',
  'products.create',
  'products.edit',
  'products.delete',
  'inventory.view',
  'inventory.adjust',
  'purchases.create',
  'purchases.approve',
  'sales.create',
  'sales.view',
  'sales.refund',
  'discounts.apply',
  'discounts.approve',
  'cash.open',
  'cash.close',
  'expenses.manage',
  'customers.view',
  'customers.manage',
  'reports.view',
  'reports.financial',
  'employees.manage',
  'settings.manage',
  'branding.manage',
  'backups.manage',
  'audit.view',
] as const;

export type Permission = (typeof ALL_PERMISSIONS)[number];

export interface PermissionMeta {
  key: Permission;
  labelAr: string;
  labelEn: string;
  groupAr: string;
  groupEn: string;
}

export const PERMISSION_CATALOG: PermissionMeta[] = [
  { key: 'products.view', labelAr: 'عرض المنتجات', labelEn: 'View Products', groupAr: 'المنتجات', groupEn: 'Products' },
  { key: 'products.create', labelAr: 'إضافة منتجات', labelEn: 'Create Products', groupAr: 'المنتجات', groupEn: 'Products' },
  { key: 'products.edit', labelAr: 'تعديل المنتجات والصور والمقاسات', labelEn: 'Edit Products, Images & Sizes', groupAr: 'المنتجات', groupEn: 'Products' },
  { key: 'products.delete', labelAr: 'أرشفة/حذف المنتجات', labelEn: 'Archive/Delete Products', groupAr: 'المنتجات', groupEn: 'Products' },
  { key: 'inventory.view', labelAr: 'عرض المخزون', labelEn: 'View Inventory', groupAr: 'المخزون', groupEn: 'Inventory' },
  { key: 'inventory.adjust', labelAr: 'تسوية المخزون والأعداد', labelEn: 'Adjust Stock Quantities', groupAr: 'المخزون', groupEn: 'Inventory' },
  { key: 'purchases.create', labelAr: 'إنشاء أوامر شراء', labelEn: 'Create Purchase Orders', groupAr: 'المشتريات', groupEn: 'Purchasing' },
  { key: 'purchases.approve', labelAr: 'اعتماد واستلام المشتريات', labelEn: 'Approve & Receive POs', groupAr: 'المشتريات', groupEn: 'Purchasing' },
  { key: 'sales.create', labelAr: 'إجراء مبيعات الكاشير', labelEn: 'Create POS Sales', groupAr: 'المبيعات', groupEn: 'Sales' },
  { key: 'sales.view', labelAr: 'عرض سجل المبيعات', labelEn: 'View Sales History', groupAr: 'المبيعات', groupEn: 'Sales' },
  { key: 'sales.refund', labelAr: 'تنفيذ المرتجعات', labelEn: 'Process Refunds & Returns', groupAr: 'المبيعات', groupEn: 'Sales' },
  { key: 'discounts.apply', labelAr: 'تطبيق خصومات', labelEn: 'Apply Discounts', groupAr: 'الخصومات', groupEn: 'Discounts' },
  { key: 'discounts.approve', labelAr: 'اعتماد خصومات استثنائية', labelEn: 'Approve Exceptional Discounts', groupAr: 'الخصومات', groupEn: 'Discounts' },
  { key: 'cash.open', labelAr: 'فتح وردية خزينة', labelEn: 'Open Register Shift', groupAr: 'الخزينة', groupEn: 'Cash Register' },
  { key: 'cash.close', labelAr: 'إغلاق وردية خزينة', labelEn: 'Close Register Shift', groupAr: 'الخزينة', groupEn: 'Cash Register' },
  { key: 'expenses.manage', labelAr: 'إدارة المصروفات', labelEn: 'Manage Expenses', groupAr: 'المالية', groupEn: 'Finance' },
  { key: 'customers.view', labelAr: 'عرض العملاء', labelEn: 'View Customers', groupAr: 'العملاء', groupEn: 'Customers' },
  { key: 'customers.manage', labelAr: 'إدارة بيانات وأرصدة العملاء', labelEn: 'Manage Customers & Credit', groupAr: 'العملاء', groupEn: 'Customers' },
  { key: 'reports.view', labelAr: 'عرض التقارير التشغيلية', labelEn: 'View Operational Reports', groupAr: 'التقارير', groupEn: 'Reports' },
  { key: 'reports.financial', labelAr: 'عرض التقارير المالية والأرباح', labelEn: 'View Financial & Profit Reports', groupAr: 'التقارير', groupEn: 'Reports' },
  { key: 'employees.manage', labelAr: 'إدارة الموظفين والوظائف والصلاحيات', labelEn: 'Manage Staff, Jobs & Permissions', groupAr: 'الإدارة', groupEn: 'Administration' },
  { key: 'settings.manage', labelAr: 'إدارة إعدادات النظام والأجهزة', labelEn: 'Manage Settings & Hardware', groupAr: 'الإدارة', groupEn: 'Administration' },
  { key: 'branding.manage', labelAr: 'تخصيص ألوان وهوية البراند', labelEn: 'Customize Brand Colors & Identity', groupAr: 'الإدارة', groupEn: 'Administration' },
  { key: 'backups.manage', labelAr: 'إدارة النسخ الاحتياطي', labelEn: 'Manage Backups & Restore', groupAr: 'الإدارة', groupEn: 'Administration' },
  { key: 'audit.view', labelAr: 'عرض سجل التدقيق', labelEn: 'View Audit Trail', groupAr: 'الإدارة', groupEn: 'Administration' },
];

export const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  owner: [...ALL_PERMISSIONS],
  supervisor: [
    'products.view',
    'products.create',
    'products.edit',
    'inventory.view',
    'inventory.adjust',
    'purchases.create',
    'purchases.approve',
    'sales.create',
    'sales.view',
    'sales.refund',
    'discounts.apply',
    'discounts.approve',
    'cash.open',
    'cash.close',
    'expenses.manage',
    'customers.view',
    'customers.manage',
    'reports.view',
  ],
  cashier: [
    'products.view',
    'sales.create',
    'sales.view',
    'discounts.apply',
    'cash.open',
    'cash.close',
    'customers.view',
  ],
  customer: [],
};

export interface AuthUserLike {
  id: string;
  role: UserRole;
  permissions: string[];
  maxDiscountPercent: number;
  isActive: boolean;
}

export function normalizeJobCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

export function hasPermission(user: AuthUserLike | null | undefined, permission: Permission): boolean {
  if (!user || !user.isActive) return false;
  if (user.role === 'owner') return true;
  if (user.role === 'customer') return false;
  return user.permissions.includes(permission);
}

export function hasAnyPermission(user: AuthUserLike | null | undefined, permissions: Permission[]): boolean {
  return permissions.some((p) => hasPermission(user, p));
}

export function canApplyDiscountPercent(
  user: AuthUserLike | null | undefined,
  requestedPercent: number,
): { allowed: boolean; requiresSupervisorApproval: boolean } {
  if (!user || !user.isActive || user.role === 'customer') {
    return { allowed: false, requiresSupervisorApproval: false };
  }
  if (requestedPercent <= 0) {
    return { allowed: true, requiresSupervisorApproval: false };
  }
  if (user.role === 'owner' || hasPermission(user, 'discounts.approve')) {
    return { allowed: true, requiresSupervisorApproval: false };
  }
  if (!hasPermission(user, 'discounts.apply')) {
    return { allowed: false, requiresSupervisorApproval: true };
  }
  if (requestedPercent <= user.maxDiscountPercent) {
    return { allowed: true, requiresSupervisorApproval: false };
  }
  return { allowed: false, requiresSupervisorApproval: true };
}
