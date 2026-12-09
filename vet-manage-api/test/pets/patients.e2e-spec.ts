import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import configuration from '../../src/config/configuration.js';
import { ROLES } from '../../src/config/roles.catalog.js';
import { GlobalExceptionFilter } from '../../src/common/errors/global-exception.filter.js';
import { PetsModule } from '../../src/modules/pets/pets.module.js';
import { BreedRepository } from '../../src/modules/pets/repositories/breed.repository.js';
import { PatientRepository } from '../../src/modules/pets/repositories/patient.repository.js';
import { SpeciesRepository } from '../../src/modules/pets/repositories/species.repository.js';
import { ClientsRepository } from '../../src/modules/clients/repositories/clients.repository.js';
import { PrismaService } from '../../src/infrastructure/database/prisma/prisma.service.js';
import { AuditService } from '../../src/modules/audit/services/audit.service.js';
import { AccessService } from '../../src/modules/identity/services/access.service.js';
import { TokenService } from '../../src/modules/identity/services/token.service.js';

const DOG = '123e4567-e89b-12d3-a456-426614174000';
const CAT = '123e4567-e89b-12d3-a456-426614174001';
const LABRADOR = '223e4567-e89b-12d3-a456-426614174000';
const POODLE = '223e4567-e89b-12d3-a456-426614174001';
const OLD_BREED = '223e4567-e89b-12d3-a456-426614174002';
const SIAMESE = '223e4567-e89b-12d3-a456-426614174003';
const ACTIVE_CLIENT = '323e4567-e89b-12d3-a456-426614174000';
const ACTIVE_CLIENT_JOSE = '323e4567-e89b-12d3-a456-426614174002';
const DEACTIVATED_CLIENT = '323e4567-e89b-12d3-a456-426614174001';
const MISSING = '923e4567-e89b-12d3-a456-426614174999';

const permissionsOf = (role: string) => new Set(ROLES.find((r) => r.name === role)?.permissions ?? []);

describe('PatientsController (e2e)', () => {
  let app: INestApplication;
  let permissions: Set<string>;
  let patients: Array<Record<string, unknown>>;

  const speciesDb = [
    { id: DOG, name: 'Canino', isActive: true },
    { id: CAT, name: 'Felino', isActive: true },
  ];
  const breedsDb = [
    { id: LABRADOR, name: 'Labrador', speciesId: DOG, isActive: true },
    { id: POODLE, name: 'Poodle', speciesId: DOG, isActive: true },
    { id: OLD_BREED, name: 'Antigua', speciesId: DOG, isActive: false },
    { id: SIAMESE, name: 'Siamés', speciesId: CAT, isActive: true },
  ];
  const clientsDb = [
    { id: ACTIVE_CLIENT, status: 'ACTIVE', person: { identification: '0961441234', firstName: 'Ana', lastName: 'Pérez' } },
    { id: ACTIVE_CLIENT_JOSE, status: 'ACTIVE', person: { identification: '1710034065', firstName: 'José', lastName: 'López' } },
    { id: DEACTIVATED_CLIENT, status: 'DEACTIVATED', person: { identification: '1710034065', firstName: 'José', lastName: 'López' } },
  ];

  const tokens = { verify: vi.fn(async () => 'user-1') };
  const audit = { record: vi.fn(async () => undefined) };
  const prisma = { $transaction: vi.fn(async (run: (client: unknown) => unknown) => run({})) };
  const access = {
    findActiveUser: vi.fn(async () => ({ id: 'user-1' })),
    getPermissionKeys: vi.fn(async () => permissions),
  };
  const speciesRepo = { findById: vi.fn(async (id: string) => speciesDb.find((s) => s.id === id) ?? null) };
  const breedRepo = {
    findById: vi.fn(async (id: string) => breedsDb.find((b) => b.id === id) ?? null),
    findActiveBySpecies: vi.fn(async (speciesId: string) =>
      breedsDb
        .filter((b) => b.speciesId === speciesId && b.isActive)
        .map(({ id, name }) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name))),
  };
  const clientsRepo = { findById: vi.fn(async (id: string) => clientsDb.find((c) => c.id === id) ?? null) };
  // Simula la secuencia pet_code_seq de la base de datos.
  let futureAppointments = 0;
  const petRepo = {
    create: vi.fn(async (data: Record<string, unknown>) => {
      const created = {
        id: `patient-${patients.length + 1}`,
        code: `PAC-${String(patients.length + 1).padStart(6, '0')}`,
        status: 'ACTIVE',
        createdAt: new Date('2026-11-19T12:00:00.000Z'),
        species: speciesDb.find((s) => s.id === data.speciesId),
        breed: breedsDb.find((b) => b.id === data.breedId),
        ...data,
      };
      patients.push(created);
      return created;
    }),
    findForStatusChange: vi.fn(async (id: string) => {
      const patient = patients.find((p) => p.id === id);
      if (!patient) return null;
      return { id: patient.id, code: patient.code, name: patient.name, status: patient.status };
    }),
    countFuturePendingAppointments: vi.fn(async () => futureAppointments),
    updateStatus: vi.fn(async (id: string, status: string) => {
      const patient = patients.find((p) => p.id === id);
      if (patient) patient.status = status;
      return { id, status };
    }),
    // Filtrado en memoria para ejercitar DTO, guard y envelope sin base de datos.
    searchPatients: vi.fn(async (query: { search?: string; page: number; pageSize: number }) => {
      const asDate = (value: unknown) => {
        if (value instanceof Date) return value;
        const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(value));
        return match ? new Date(`${match[3]}-${match[2]}-${match[1]}T00:00:00.000Z`) : new Date(0);
      };
      const normalize = (value: string) =>
        value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ñ/g, 'n');

      const records = patients.map((p) => {
        const client = clientsDb.find((c) => c.id === p.clientId) ?? clientsDb[0];
        return {
          id: String(p.id),
          code: String(p.code),
          name: String(p.name),
          gender: p.gender as 'MALE' | 'FEMALE',
          birthDate: asDate(p.birthDate),
          weightKg: p.weightKg as never,
          heightCm: p.heightCm as never,
          reproductiveStatus: p.reproductiveStatus as never,
          color: (p.color as string | null) ?? null,
          status: p.status as 'ACTIVE' | 'INACTIVE' | 'DEACTIVATED',
          createdAt: p.createdAt as Date,
          client: { person: client.person },
          species: p.species as { id: string; name: string },
          breed: p.breed as { id: string; name: string },
        };
      });

      const term = query.search?.trim();
      let filtered = records;
      if (term) {
        if (/^PAC-\d{4,6}$/i.test(term)) {
          filtered = records.filter((record) => record.code === term.toUpperCase());
        } else if (/^\d{5,10}$/.test(term)) {
          filtered = records.filter((record) => record.client.person.identification.startsWith(term));
        } else {
          const normalized = normalize(term);
          filtered = records.filter((record) =>
            (normalized.length >= 2 && normalize(record.name).includes(normalized)) ||
            (normalized.length >= 3 && normalize(record.client.person.firstName).includes(normalized)),
          );
        }
      }

      const sorted = [...filtered].sort(
        (a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code),
      );
      return {
        patients: sorted.slice((query.page - 1) * query.pageSize, query.page * query.pageSize),
        total: sorted.length,
      };
    }),
  };

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://user:pass@localhost:5432/vet_manage';
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'secret-for-testing-only-at-least-32-chars-long';
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, load: [configuration] }), PetsModule],
    })
      .overrideProvider(PrismaService).useValue(prisma)
      .overrideProvider(AuditService).useValue(audit)
      .overrideProvider(SpeciesRepository).useValue(speciesRepo)
      .overrideProvider(BreedRepository).useValue(breedRepo)
      .overrideProvider(PatientRepository).useValue(petRepo)
      .overrideProvider(ClientsRepository).useValue(clientsRepo)
      .overrideProvider(TokenService).useValue(tokens)
      .overrideProvider(AccessService).useValue(access)
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();
  });

  beforeEach(() => {
    patients = [];
    futureAppointments = 0;
    permissions = permissionsOf('receptionist');
  });

  afterAll(async () => {
    await app?.close();
  });

  const validPatient = (overrides: Record<string, unknown> = {}) => ({
    name: 'Firulais',
    speciesId: DOG,
    breedId: LABRADOR,
    gender: 'MALE',
    birthDate: '10-05-2024',
    weightKg: 12.5,
    heightCm: 45,
    reproductiveStatus: 'STERILIZED',
    color: 'Café',
    clientId: ACTIVE_CLIENT,
    ...overrides,
  });

  const post = (body: Record<string, unknown>) =>
    request(app.getHttpServer()).post('/pets').set('Authorization', 'Bearer t').send(body);

  describe('POST /pets', () => {
    it('registra un paciente activo con código PAC-NNNNNN (201)', async () => {
      const res = await post(validPatient()).expect(201);

      expect(res.body.message).toBe('Paciente registrado exitosamente');
      expect(res.body.data).toMatchObject({
        name: 'Firulais',
        status: 'ACTIVE',
        clientId: ACTIVE_CLIENT,
        birthDate: '10-05-2024',
        weightKg: 12.5,
        species: { id: DOG, name: 'Canino' },
        breed: { id: LABRADOR, name: 'Labrador' },
      });
      expect(res.body.data.code).toMatch(/^PAC-\d{6}$/);
      expect(audit.record).toHaveBeenCalledWith({}, expect.objectContaining({ actorId: 'user-1', action: 'Registrar', module: 'Pacientes' }));
    });

    it('asigna códigos distintos a pacientes consecutivos (201)', async () => {
      const first = await post(validPatient()).expect(201);
      const second = await post(validPatient({ name: 'Luna' })).expect(201);

      expect(first.body.data.code).not.toBe(second.body.data.code);
    });

    it('permite registrar al Veterinario (201)', async () => {
      permissions = permissionsOf('veterinarian');

      await post(validPatient()).expect(201);
    });

    it('permite registrar al Gerente (201)', async () => {
      permissions = permissionsOf('manager');

      await post(validPatient()).expect(201);
    });

    it('registra sin color (201)', async () => {
      const { color: _color, ...withoutColor } = validPatient();
      const res = await post(withoutColor).expect(201);

      expect(res.body.data.color).toBeNull();
    });

    it('ignora el código enviado por el usuario (201)', async () => {
      const res = await post(validPatient({ code: 'PAC-999999' })).expect(201);

      expect(res.body.data.code).toBe('PAC-000001');
    });

    it('rechaza campos obligatorios vacíos y los lista (400)', async () => {
      const res = await post({ clientId: ACTIVE_CLIENT, name: '' }).expect(400);

      expect(res.body.message).toBe('Por favor, complete todos los campos obligatorios');
      expect(res.body.errors).toEqual(expect.arrayContaining(['name', 'speciesId', 'breedId', 'birthDate']));
      expect(patients).toHaveLength(0);
    });

    it('exige un cliente (400)', async () => {
      const { clientId: _clientId, ...withoutClient } = validPatient();
      const res = await post(withoutClient).expect(400);

      expect(res.body.message).toBe('Debe seleccionar un cliente registrado');
    });

    it('rechaza un cliente inexistente (404)', async () => {
      const res = await post(validPatient({ clientId: MISSING })).expect(404);

      expect(res.body.message).toBe('Debe seleccionar un cliente registrado');
    });

    it('rechaza un cliente dado de baja (409)', async () => {
      const res = await post(validPatient({ clientId: DEACTIVATED_CLIENT })).expect(409);

      expect(res.body.message).toBe('El cliente está desactivado');
      expect(patients).toHaveLength(0);
    });

    it.each([
      ['2024-05-10', 'Fecha de nacimiento inválida'],
      ['31-02-2024', 'Fecha de nacimiento inválida'],
      ['01-01-2999', 'La fecha de nacimiento no puede ser posterior a la fecha actual'],
    ])('rechaza la fecha %s (400) con un mensaje según el error', async (birthDate, message) => {
      const res = await post(validPatient({ birthDate })).expect(400);

      expect(res.body.message).toBe(message);
    });

    it.each([{ weightKg: 0 }, { heightCm: -1 }, { weightKg: 'abc' }])('rechaza %j (400)', async (override) => {
      const res = await post(validPatient(override)).expect(400);

      expect(res.body.message).toBe('El peso y la talla deben ser valores numéricos mayores que cero');
      expect(res.body.errors).toEqual(Object.keys(override));
    });

    it('rechaza una raza de otra especie (400)', async () => {
      const res = await post(validPatient({ breedId: SIAMESE })).expect(400);

      expect(res.body.message).toBe('La raza no corresponde a la especie seleccionada');
    });

    it('rechaza una raza inactiva (409)', async () => {
      await post(validPatient({ breedId: OLD_BREED })).expect(409);
    });

    it('requiere autenticación (401)', async () => {
      await request(app.getHttpServer()).post('/pets').send(validPatient()).expect(401);
    });

    it('requiere pets:create (403)', async () => {
      permissions = permissionsOf('veterinary_technician');

      await post(validPatient()).expect(403);
      expect(patients).toHaveLength(0);
    });
  });

  describe('GET /pets/species/:speciesId/breeds', () => {
    const get = (speciesId: string) =>
      request(app.getHttpServer()).get(`/pets/species/${speciesId}/breeds`).set('Authorization', 'Bearer t');

    it('devuelve solo las razas activas de la especie, ordenadas (200)', async () => {
      const res = await get(DOG).expect(200);

      expect(res.body.data).toEqual([{ id: LABRADOR, name: 'Labrador' }, { id: POODLE, name: 'Poodle' }]);
    });

    it('devuelve una lista vacía si la especie no tiene razas activas (200)', async () => {
      const res = await get(MISSING).expect(200);

      expect(res.body.data).toEqual([]);
    });

    it('rechaza un identificador sin formato UUID (400)', async () => {
      await get('no-uuid').expect(400);
    });

    it('requiere breeds:read (403)', async () => {
      permissions = new Set(['pets:create']);

      await get(DOG).expect(403);
    });
  });

  describe('GET /pets', () => {
    const get = (query = '') =>
      request(app.getHttpServer()).get(`/pets${query}`).set('Authorization', 'Bearer t');

    it('devuelve el listado paginado con la estructura de la HU (200)', async () => {
      await post(validPatient({ name: 'Firulais' })).expect(201);
      await post(validPatient({ name: 'Luna' })).expect(201);

      const res = await get().expect(200);

      expect(res.body.data).toMatchObject({ page: 1, pageSize: 20, total: 2, totalPages: 1 });
      expect(res.body.data.items.map((item: { name: string }) => item.name)).toEqual(['Firulais', 'Luna']);
      expect(res.body.data.items[0]).toMatchObject({
        code: expect.stringMatching(/^PAC-\d{6}$/),
        birthDate: '10-05-2024',
        species: { id: DOG, name: 'Canino' },
        breed: { id: LABRADOR, name: 'Labrador' },
        client: { identification: '0961441234', firstName: 'Ana', lastName: 'Pérez' },
        status: 'ACTIVE',
      });
    });

    it('busca por nombre parcial del paciente (200)', async () => {
      await post(validPatient({ name: 'Firulais' })).expect(201);
      await post(validPatient({ name: 'Luna' })).expect(201);

      const res = await get('?search=fir').expect(200);
      expect(res.body.data.items.map((item: { name: string }) => item.name)).toEqual(['Firulais']);
    });

    it('ignora espacios, mayúsculas y tildes (200)', async () => {
      await post(validPatient({ name: 'José' })).expect(201);

      const res = await get('?search=%20JOSE%20').expect(200);
      expect(res.body.data.items.map((item: { name: string }) => item.name)).toEqual(['José']);
    });

    it('busca por código exacto (200)', async () => {
      await post(validPatient({ name: 'Firulais' })).expect(201);

      const res = await get('?search=pac-000001').expect(200);
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0].code).toBe('PAC-000001');
    });

    it('busca por código de 4 dígitos del ejemplo de la HU (200)', async () => {
      patients.push({
        id: 'patient-legacy',
        ...validPatient(),
        code: 'PAC-0001',
        status: 'ACTIVE',
        createdAt: new Date('2026-11-19T12:00:00.000Z'),
        species: speciesDb[0],
        breed: breedsDb[0],
      });

      const res = await get('?search=pac-0001').expect(200);
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0].code).toBe('PAC-0001');
    });

    it('devuelve totalPages 0 para un código inexistente (200)', async () => {
      await post(validPatient()).expect(201);

      const res = await get('?search=PAC-999999').expect(200);
      expect(res.body.data).toMatchObject({ items: [], total: 0, totalPages: 0 });
    });

    it('busca por primer nombre del cliente con 3 o más caracteres (200)', async () => {
      await post(validPatient({ name: 'Firulais' })).expect(201);
      await post(validPatient({ name: 'Luna', clientId: ACTIVE_CLIENT_JOSE })).expect(201);

      const res = await get('?search=ana').expect(200);
      expect(res.body.data.items.map((item: { name: string }) => item.name)).toEqual(['Firulais']);
    });

    it('busca por primer nombre del cliente con acento (200)', async () => {
      await post(validPatient({ name: 'Luna', clientId: ACTIVE_CLIENT_JOSE })).expect(201);

      const res = await get('?search=jose').expect(200);
      expect(res.body.data.items.map((item: { name: string }) => item.name)).toEqual(['Luna']);
    });

    it('busca por prefijo de cédula de 5 a 10 dígitos (200)', async () => {
      await post(validPatient({ name: 'Firulais' })).expect(201);
      await post(validPatient({ name: 'Luna', clientId: ACTIVE_CLIENT_JOSE })).expect(201);

      const res = await get('?search=096144').expect(200);
      expect(res.body.data.items.map((item: { name: string }) => item.name)).toEqual(['Firulais']);
    });

    it('trata 4 dígitos como texto de nombre y no como cédula (200)', async () => {
      await post(validPatient({ name: 'Firulais' })).expect(201);

      const res = await get('?search=0961').expect(200);
      expect(res.body.data.items).toEqual([]);
    });

    it('combina coincidencias sin duplicar pacientes (200)', async () => {
      await post(validPatient({ name: 'Ana' })).expect(201);

      const res = await get('?search=ana').expect(200);
      expect(res.body.data.total).toBe(1);
      expect(res.body.data.items).toHaveLength(1);
    });

    it('muestra un listado vacío cuando no hay coincidencias (200)', async () => {
      await post(validPatient()).expect(201);

      const res = await get('?search=zzzzz').expect(200);
      expect(res.body.data).toMatchObject({ items: [], total: 0, totalPages: 0 });
    });

    it('devuelve el listado completo con search vacío (200)', async () => {
      await post(validPatient({ name: 'Firulais' })).expect(201);

      const res = await get('?search=').expect(200);
      expect(res.body.data.items).toHaveLength(1);
    });

    it('incluye pacientes Activo, Inactivo y Dado de baja (200)', async () => {
      await post(validPatient({ name: 'Activo' })).expect(201);
      patients.push({
        ...patients[0], id: 'patient-2', code: 'PAC-000002', name: 'Inactivo', status: 'INACTIVE',
      });
      patients.push({
        ...patients[0], id: 'patient-3', code: 'PAC-000003', name: 'Dado de baja', status: 'DEACTIVATED',
      });

      const res = await get().expect(200);
      expect(res.body.data.total).toBe(3);
      expect(res.body.data.items.map((item: { status: string }) => item.status).sort()).toEqual([
        'ACTIVE', 'DEACTIVATED', 'INACTIVE',
      ]);
    });

    it('devuelve la segunda página conservando el total (200)', async () => {
      for (let i = 0; i < 21; i += 1) {
        await post(validPatient({ name: `Paciente ${String(i).padStart(2, '0')}` })).expect(201);
      }

      const res = await get('?page=2&pageSize=20').expect(200);
      expect(res.body.data).toMatchObject({ page: 2, pageSize: 20, total: 21, totalPages: 2 });
      expect(res.body.data.items).toHaveLength(1);
    });

    it('rechaza un término de un carácter (400)', async () => {
      const res = await get('?search=a').expect(400);
      expect(res.body.message).toBe('Ingrese al menos 2 caracteres para buscar por nombre o el código del paciente');
    });

    it('rechaza page=0 y pageSize=101 (400)', async () => {
      await get('?page=0').expect(400);
      await get('?pageSize=101').expect(400);
    });

    it('requiere autenticación (401)', async () => {
      await request(app.getHttpServer()).get('/pets').expect(401);
    });

    it('requiere pets:read (403)', async () => {
      permissions = new Set(['pets:create']);
      await get().expect(403);
    });

    it('permite consultar al Técnico Veterinario (200)', async () => {
      permissions = permissionsOf('veterinary_technician');
      await get().expect(200);
    });
  });

  describe('PATCH /pets/:patientId/inactivate', () => {
    const patch = (id: string) =>
      request(app.getHttpServer()).patch(`/pets/${id}/inactivate`).set('Authorization', 'Bearer t');

    it('inactiva un paciente activo (200)', async () => {
      permissions = new Set(['pets:inactivate']);
      patients.push({ id: '11111111-1111-4111-8111-111111111111', code: 'PAC-000001', name: 'Firulais', status: 'ACTIVE' });

      const res = await patch('11111111-1111-4111-8111-111111111111').expect(200);
      expect(res.body.message).toBe('Paciente inactivado exitosamente');
      expect(res.body.data).toEqual({ id: '11111111-1111-4111-8111-111111111111', status: 'INACTIVE' });
    });

    it('rechaza UUID inválido (400)', async () => {
      permissions = new Set(['pets:inactivate']);
      await patch('not-a-uuid').expect(400);
    });

    it('requiere sesión (401)', async () => {
      await request(app.getHttpServer()).patch('/pets/11111111-1111-4111-8111-111111111111/inactivate').expect(401);
    });

    it('requiere pets:inactivate (403)', async () => {
      permissions = new Set(['pets:read']);
      await patch('11111111-1111-4111-8111-111111111111').expect(403);
    });

    it('responde 404 si no existe', async () => {
      permissions = new Set(['pets:inactivate']);
      const res = await patch('11111111-1111-4111-8111-111111111111').expect(404);
      expect(res.body.message).toBe('Paciente no encontrado');
    });

    it('responde 409 si ya está inactivo', async () => {
      permissions = new Set(['pets:inactivate']);
      patients.push({ id: '11111111-1111-4111-8111-111111111111', code: 'PAC-000001', name: 'Firulais', status: 'INACTIVE' });
      const res = await patch('11111111-1111-4111-8111-111111111111').expect(409);
      expect(res.body.message).toBe('El paciente ya está inactivo');
    });

    it('responde 409 si tiene citas futuras pendientes', async () => {
      permissions = new Set(['pets:inactivate']);
      futureAppointments = 1;
      patients.push({ id: '11111111-1111-4111-8111-111111111111', code: 'PAC-000001', name: 'Firulais', status: 'ACTIVE' });
      const res = await patch('11111111-1111-4111-8111-111111111111').expect(409);
      expect(res.body.message).toContain('citas futuras');
    });
  });
});
