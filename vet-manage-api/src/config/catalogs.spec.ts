import { PERMISSIONS } from './permissions.catalog.js';
import { PERMISSION_CATALOGS } from './permissions.catalog.js';
import { ROLES } from './roles.catalog.js';

const keysOf = (roleName: string) =>
  new Set<string>(ROLES.find((role) => role.name === roleName)?.permissions ?? []);

describe('Catálogos de permisos y roles', () => {
  it('mantiene catálogos separados por módulo y los agrega en una colección plana', () => {
    expect(PERMISSION_CATALOGS).toHaveLength(6);
    expect(PERMISSION_CATALOGS.every((catalog) => catalog.length > 0)).toBe(true);
    expect(PERMISSIONS.length).toBe(PERMISSION_CATALOGS.reduce((total, catalog) => total + catalog.length, 0));
    expect(PERMISSIONS.some((permission) => permission.key === 'inventory:manage-products')).toBe(true);
    expect(PERMISSIONS.some((permission) => permission.key === 'inventory:register-exit')).toBe(true);
  });

  it('no repite claves de permisos y todas siguen el formato modulo:accion', () => {
    const keys = PERMISSIONS.map((permission) => permission.key);

    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(key).toMatch(/^[a-z-]+:[a-z-]+$/);
  });

  it('declara el superadmin de pruebas y los roles operativos', () => {
    expect(ROLES.map((role) => role.name)).toEqual([
      'superadmin', 'administrator', 'manager', 'veterinarian', 'veterinary_technician',
      'receptionist', 'cashier', 'warehouse_keeper', 'client',
    ]);
  });

  it('solo asigna permisos declarados en el catálogo', () => {
    const declared = new Set<string>(PERMISSIONS.map((permission) => permission.key));

    for (const role of ROLES) {
      for (const key of role.permissions) expect(declared.has(key), `${role.name}: ${key}`).toBe(true);
    }
  });

  // Matriz de roles y permisos del Módulo 1, sección 2.4: especies (HU-13 a HU-16) y razas (HU-17 a HU-20).
  const manage = ['create', 'read', 'update', 'change-status'];
  describe.each(['species', 'breeds'])('permisos de %s', (catalog) => {
    it.each([
      ['administrator', []],
      ['manager', ['read']],
      ['veterinarian', manage],
      ['veterinary_technician', ['read']],
      ['receptionist', ['read']],
      ['cashier', []],
      ['warehouse_keeper', []],
      ['client', []],
    ])('%s sigue la matriz', (role, actions) => {
      const granted = [...keysOf(role)].filter((key) => key.startsWith(`${catalog}:`));

      expect(granted.sort()).toEqual(actions.map((action) => `${catalog}:${action}`).sort());
    });
  });

  it('el Administrador gestiona usuarios y auditoría pero no clientes ni pacientes', () => {
    const admin = keysOf('administrator');

    expect(admin.has('users:create')).toBe(true);
    expect(admin.has('roles:manage-permissions')).toBe(true);
    expect(admin.has('audit:export')).toBe(true);
    expect([...admin].some((key) => key.startsWith('clients:') || key.startsWith('pets:'))).toBe(false);
  });

  it('el Administrador no tiene acceso a especies ni razas (matriz 2.4, HU-20)', () => {
    const admin = keysOf('administrator');
    expect([...admin].filter((key) => key.startsWith('breeds:') || key.startsWith('species:'))).toEqual([]);
  });

  it('solo Gerente, Veterinario, Técnico Veterinario y Recepcionista consultan razas (HU-20)', () => {
    const withBreedRead = ['administrator', 'manager', 'veterinarian', 'veterinary_technician', 'receptionist', 'cashier', 'warehouse_keeper']
      .filter((name) => keysOf(name).has('breeds:read'));
    expect(withBreedRead).toEqual(['manager', 'veterinarian', 'veterinary_technician', 'receptionist']);
  });

  it('el superadmin tiene todos los permisos y no es visible para administración normal', () => {
    const superadmin = ROLES.find((role) => role.name === 'superadmin');

    expect(superadmin?.visible).toBe(false);
    expect(keysOf('superadmin')).toEqual(new Set(PERMISSIONS.map((permission) => permission.key)));
  });

  it('solo asigna la configuración de IVA al Administrador y al Superadministrador de pruebas', () => {
    expect(PERMISSIONS.some((permission) => permission.key === 'inventory:configure-vat')).toBe(true);
    expect(keysOf('administrator').has('inventory:configure-vat')).toBe(true);
    expect(keysOf('superadmin').has('inventory:configure-vat')).toBe(true);
    expect(keysOf('manager').has('inventory:configure-vat')).toBe(false);
    expect(keysOf('warehouse_keeper').has('inventory:configure-vat')).toBe(false);
  });

  it('solo asigna la configuración inicial de promociones al Gerente y Superadministrador', () => {
    expect(PERMISSIONS.some((permission) => permission.key === 'inventory:configure-promotions')).toBe(true);
    expect(keysOf('manager').has('inventory:configure-promotions')).toBe(true);
    expect(keysOf('superadmin').has('inventory:configure-promotions')).toBe(true);
    for (const role of ['administrator', 'warehouse_keeper', 'cashier', 'veterinarian']) {
      expect(keysOf(role).has('inventory:configure-promotions'), role).toBe(false);
    }
  });

  it('el Recepcionista no puede dar de baja clientes ni pacientes', () => {
    const receptionist = keysOf('receptionist');

    expect(receptionist.has('clients:create')).toBe(true);
    expect(receptionist.has('clients:inactivate')).toBe(true);
    expect(receptionist.has('clients:deactivate')).toBe(false);
    expect(receptionist.has('pets:deactivate')).toBe(false);
  });

  it('el Veterinario registra, actualiza e inactiva pacientes, pero no da de baja', () => {
    const veterinarian = keysOf('veterinarian');

    expect(veterinarian.has('pets:create')).toBe(true);
    expect(veterinarian.has('pets:update')).toBe(true);
    expect(veterinarian.has('pets:deactivate')).toBe(false);
    expect(veterinarian.has('pets:inactivate')).toBe(true);
    expect(veterinarian.has('pets:activate')).toBe(false);
  });

  it('el Técnico Veterinario registra informes pero no los corrige', () => {
    const technician = keysOf('veterinary_technician');

    expect(technician.has('procedure-reports:create')).toBe(true);
    expect(technician.has('procedure-reports:correct')).toBe(false);
    expect(technician.has('clients:read')).toBe(true);
    expect(technician.has('clients:create')).toBe(false);
  });

  it('permite solo a Gerente y Veterinario registrar tipos de procedimiento (HU-37)', () => {
    for (const role of ['manager', 'veterinarian']) {
      expect(keysOf(role).has('procedure-types:create')).toBe(true);
      expect(keysOf(role).has('procedure-types:read')).toBe(true);
    }
    expect(keysOf('veterinary_technician').has('procedure-types:read')).toBe(true);
    expect(keysOf('veterinary_technician').has('procedure-types:create')).toBe(false);
    expect(keysOf('administrator').has('procedure-types:create')).toBe(false);
  });

  it('permite solo a Gerente y Veterinario inactivar tipos de procedimiento (HU-38)', () => {
    for (const role of ['manager', 'veterinarian']) {
      expect(keysOf(role).has('procedure-types:inactivate')).toBe(true);
    }
    expect(keysOf('veterinary_technician').has('procedure-types:inactivate')).toBe(false);
    expect(keysOf('administrator').has('procedure-types:inactivate')).toBe(false);
  });

  it('permite solo a Gerente y Veterinario gestionar el catálogo de procedimientos (HU-39)', () => {
    for (const role of ['manager', 'veterinarian']) {
      expect(keysOf(role).has('procedures:create')).toBe(true);
      expect(keysOf(role).has('procedures:read')).toBe(true);
      expect(keysOf(role).has('procedures:deactivate')).toBe(true);
      expect(keysOf(role).has('inventory:read')).toBe(true);
    }
    expect(keysOf('veterinary_technician').has('procedures:read')).toBe(true);
    expect(keysOf('veterinary_technician').has('procedures:create')).toBe(false);
    expect(keysOf('veterinary_technician').has('procedures:deactivate')).toBe(false);
    expect(keysOf('administrator').has('procedures:create')).toBe(false);
  });

  it('Gerente y Bodeguero pueden gestionar el catálogo de inventario (HU-01)', () => {
    const catalogPermissions = [
      'inventory:manage-products', 'inventory:manage-categories', 'inventory:manage-brands',
    ];

    for (const role of ['manager', 'warehouse_keeper']) {
      const permissions = keysOf(role);
      expect(permissions.has('inventory:read'), role).toBe(true);
      for (const permission of catalogPermissions) expect(permissions.has(permission), `${role}: ${permission}`).toBe(true);
    }
  });

  it('Administrador y Gerente configuran la agenda', () => {
    for (const name of ['administrator', 'manager']) {
      const role = keysOf(name);
      for (const key of [
        'work-schedules:manage', 'saturday-shifts:manage', 'schedule-blocks:create',
        'schedule-blocks:remove', 'rates:manage', 'resources:read-availability',
      ]) expect(role.has(key), `${name}: ${key}`).toBe(true);
      expect(role.has('daily-availability:manage-own'), name).toBe(false);
    }
  });

  it('el Veterinario define solo su disponibilidad diaria y no configura la agenda', () => {
    const veterinarian = keysOf('veterinarian');

    expect(veterinarian.has('daily-availability:manage-own')).toBe(true);
    expect(veterinarian.has('work-schedules:read')).toBe(true);
    expect(veterinarian.has('work-schedules:manage')).toBe(false);
    expect(veterinarian.has('schedule-blocks:create')).toBe(false);
    expect(veterinarian.has('rates:manage')).toBe(false);
  });

  it('el Recepcionista consulta recursos sin gestionar bloqueos ni tarifas', () => {
    const receptionist = keysOf('receptionist');

    expect(receptionist.has('resources:read-availability')).toBe(true);
    expect(receptionist.has('rates:read')).toBe(true);
    expect(receptionist.has('schedule-blocks:create')).toBe(false);
    expect(receptionist.has('rates:manage')).toBe(false);
  });

  it('solo la Recepcionista registra citas presenciales', () => {
    expect(keysOf('receptionist').has('appointments:create')).toBe(true);
    for (const name of ['administrator', 'manager', 'veterinarian', 'veterinary_technician', 'cashier']) {
      expect(keysOf(name).has('appointments:create'), name).toBe(false);
    }
  });

  it('el Bodeguero también registra entradas de lote (HU-02)', () => {
    expect(keysOf('warehouse_keeper').has('inventory:register-entry')).toBe(true);
    expect(keysOf('manager').has('inventory:register-entry')).toBe(false);
  });

  it('los actores de HU-12 pueden consultar alertas de inventario', () => {
    for (const name of ['manager', 'veterinarian', 'cashier', 'warehouse_keeper']) {
      expect(keysOf(name).has('inventory:read'), name).toBe(true);
    }
    expect(keysOf('client').size).toBe(0);
  });

  it('solo el Recepcionista, el Gerente y el Veterinario actualizan pacientes (HU-08)', () => {
    const withUpdate = ROLES.filter((role) => role.name !== 'superadmin' && keysOf(role.name).has('pets:update')).map((role) => role.name);
    expect(withUpdate.sort()).toEqual(['manager', 'receptionist', 'veterinarian']);
    expect(keysOf('veterinary_technician').has('pets:read')).toBe(true);
  });
});
