import test from 'node:test';
import assert from 'node:assert/strict';
import { canApplyDiscountPercent, DEFAULT_ROLE_PERMISSIONS, hasPermission, normalizeJobCode } from './rbac';

test('RBAC restricts cashier from financial reports and settings while allowing sales', () => {
  const cashier = {
    id: 'u-cashier',
    role: 'cashier' as const,
    permissions: DEFAULT_ROLE_PERMISSIONS.cashier,
    maxDiscountPercent: 5,
    isActive: true,
  };
  assert.equal(hasPermission(cashier, 'sales.create'), true);
  assert.equal(hasPermission(cashier, 'reports.financial'), false);
  assert.equal(hasPermission(cashier, 'settings.manage'), false);
  assert.equal(hasPermission(cashier, 'branding.manage'), false);
  assert.equal(hasPermission(cashier, 'backups.manage'), false);
});

test('Owner always has full permissions and customer has zero admin permissions', () => {
  const owner = {
    id: 'u-owner',
    role: 'owner' as const,
    permissions: [],
    maxDiscountPercent: 100,
    isActive: true,
  };
  const customer = {
    id: 'u-cust',
    role: 'customer' as const,
    permissions: ['reports.financial'],
    maxDiscountPercent: 0,
    isActive: true,
  };
  assert.equal(hasPermission(owner, 'backups.manage'), true);
  assert.equal(hasPermission(owner, 'branding.manage'), true);
  assert.equal(hasPermission(customer, 'reports.financial'), false);
  assert.equal(hasPermission(customer, 'sales.create'), false);
});

test('Discount approval thresholds enforce cashier max discount', () => {
  const cashier = {
    id: 'u-cashier',
    role: 'cashier' as const,
    permissions: DEFAULT_ROLE_PERMISSIONS.cashier,
    maxDiscountPercent: 5,
    isActive: true,
  };
  assert.deepEqual(canApplyDiscountPercent(cashier, 5), { allowed: true, requiresSupervisorApproval: false });
  assert.deepEqual(canApplyDiscountPercent(cashier, 15), { allowed: false, requiresSupervisorApproval: true });
});

test('normalizeJobCode formats Job IDs safely', () => {
  assert.equal(normalizeJobCode(' job drp 01 '), 'JOB-DRP-01');
  assert.equal(normalizeJobCode('acc_mgr#2'), 'ACC_MGR-2');
});
