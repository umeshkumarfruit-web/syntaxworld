import { PERMISSIONS, permissionsForRole } from './permission-catalog';

/** Phase 2 approved matrix (docs/06) ke niyam - galti se badle toh yeh tests fail honge */
describe('permission catalog matches approved Phase 2 matrix', () => {
  const sa = permissionsForRole('super_admin');
  const ba = permissionsForRole('branch_admin');
  const tr = permissionsForRole('trainer');
  const st = permissionsForRole('student');

  it('has unique, well-formed keys', () => {
    const keys = PERMISSIONS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(k).toMatch(/^[a-z_]+(\.[a-z_]+)+$/);
  });

  it('only Super Admin can void payments, approve refunds/discounts and manage roles', () => {
    for (const k of [
      'payments.void',
      'refunds.approve',
      'fees.discount.approve',
      'roles.manage',
      'roles.assign',
      'institute.settings.update',
      'branches.create',
    ] as const) {
      expect(sa).toContain(k);
      expect(ba).not.toContain(k);
      expect(tr).not.toContain(k);
      expect(st).not.toContain(k);
    }
  });

  it('Branch Admin handles cash fees, EMI, dues, discount (limited) and refund requests', () => {
    for (const k of [
      'fees.collect',
      'fees.reschedule',
      'fees.read',
      'fees.discount.apply',
      'fees.plans.manage', // sirf apni branch ke course (service check karti hai)
      'refunds.request',
      'receipts.read',
      'cash.close',
    ] as const) {
      expect(ba).toContain(k);
      expect(sa).toContain(k);
    }
  });

  it('Trainer has no finance permissions', () => {
    const finance = tr.filter((k) =>
      /^(fees|payments|refunds|receipts|cash|expenses|salary)\./.test(k),
    );
    expect(finance).toEqual([]);
  });

  it('Student can only read own fees/payments/receipts, never collect', () => {
    expect(st).toEqual(expect.arrayContaining(['fees.read', 'payments.read', 'receipts.read']));
    expect(st).not.toContain('fees.collect');
    expect(
      st.filter((k) => /\.(create|update|delete|collect|void|approve|manage)$/.test(k)),
    ).toEqual([]);
  });

  it('Super Admin does not use geofence self-attendance or apply for leave', () => {
    expect(sa).not.toContain('attendance.self');
    expect(sa).not.toContain('leave.apply');
  });
});
