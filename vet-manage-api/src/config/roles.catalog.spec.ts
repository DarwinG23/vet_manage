import { describe, expect, it } from 'vitest';
import { PERMISSIONS } from './permissions.catalog.js';
import { ROLES } from './roles.catalog.js';

const SUPPLIER_PERMISSIONS = [
  'suppliers:create',
  'suppliers:read',
  'suppliers:update',
  'suppliers:deactivate',
  'suppliers:activate',
] as const;

describe('RBAC de proveedores', () => {
  it('incluye el catálogo de permisos de proveedores', () => {
    expect(PERMISSIONS.filter(({ key }) => key.startsWith('suppliers:')).map(({ key }) => key))
      .toEqual(SUPPLIER_PERMISSIONS);
  });

  it('asigna permisos de proveedores al Gerente y los incorpora al Superadministrador de pruebas', () => {
    const manager = ROLES.find(({ name }) => name === 'manager');
    const superadmin = ROLES.find(({ name }) => name === 'superadmin');

    expect(manager?.permissions).toEqual(expect.arrayContaining(SUPPLIER_PERMISSIONS));
    expect(superadmin?.permissions).toEqual(expect.arrayContaining(SUPPLIER_PERMISSIONS));
  });

  it('no concede permisos de proveedores automáticamente a otros roles operativos', () => {
    const otherOperationalRoles = ROLES.filter(({ name }) =>
      !['manager', 'superadmin', 'client'].includes(name),
    );

    for (const role of otherOperationalRoles) {
      expect(role.permissions.filter((key) => key.startsWith('suppliers:')), role.name).toEqual([]);
    }
  });
});

describe('RBAC de órdenes de compra (HU-27/HU-28)', () => {
  const PURCHASE_ORDER_PERMISSIONS = [
    'purchase-orders:create',
    'purchase-orders:read',
    'purchase-orders:receive',
  ] as const;

  it('incluye el catálogo de permisos de órdenes de compra', () => {
    expect(PERMISSIONS.filter(({ key }) => key.startsWith('purchase-orders:')).map(({ key }) => key))
      .toEqual(PURCHASE_ORDER_PERMISSIONS);
  });

  it('el Gerente elabora y consulta, y el Bodeguero consulta y recibe', () => {
    const manager = ROLES.find(({ name }) => name === 'manager');
    const warehouseKeeper = ROLES.find(({ name }) => name === 'warehouse_keeper');
    const superadmin = ROLES.find(({ name }) => name === 'superadmin');

    expect(manager?.permissions).toEqual(expect.arrayContaining(['purchase-orders:create', 'purchase-orders:read']));
    expect(manager?.permissions).not.toContain('purchase-orders:receive');
    expect(warehouseKeeper?.permissions).toEqual(
      expect.arrayContaining(['purchase-orders:read', 'purchase-orders:receive']),
    );
    expect(warehouseKeeper?.permissions).not.toContain('purchase-orders:create');
    expect(superadmin?.permissions).toEqual(expect.arrayContaining([...PURCHASE_ORDER_PERMISSIONS]));
  });

  it('no concede permisos de órdenes de compra a los demás roles', () => {
    const otherRoles = ROLES.filter(({ name }) => !['manager', 'warehouse_keeper', 'superadmin'].includes(name));
    for (const role of otherRoles) {
      expect(role.permissions.filter((key) => key.startsWith('purchase-orders:')), role.name).toEqual([]);
    }
  });
});

describe('RBAC de ajuste manual de existencias (HU-11)', () => {
  it('concede inventory:adjust-stock al Gerente, Bodeguero y Superadministrador', () => {
    for (const name of ['manager', 'warehouse_keeper', 'superadmin']) {
      const role = ROLES.find((candidate) => candidate.name === name);
      expect(role?.permissions, name).toContain('inventory:adjust-stock');
    }
  });

  it('no concede automáticamente el ajuste a otros roles', () => {
    const rolesWithoutAdjustment = ROLES.filter(({ name }) =>
      !['manager', 'warehouse_keeper', 'superadmin'].includes(name),
    );
    for (const role of rolesWithoutAdjustment) {
      expect(role.permissions, role.name).not.toContain('inventory:adjust-stock');
    }
  });
});

describe('RBAC de salidas por uso clínico (HU-07)', () => {
  it('solo concede inventory:register-clinical-use al Veterinario y al Superadministrador', () => {
    const granted = ROLES.filter(({ permissions }) => permissions.includes('inventory:register-clinical-use'));
    expect(granted.map(({ name }) => name).sort()).toEqual(['superadmin', 'veterinarian']);
  });
});
