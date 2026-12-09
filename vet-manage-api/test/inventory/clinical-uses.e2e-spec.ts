import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GlobalExceptionFilter } from '../../src/common/errors/global-exception.filter.js';
import { ROLES } from '../../src/config/roles.catalog.js';
import { JwtAuthGuard } from '../../src/modules/identity/guards/jwt-auth.guard.js';
import { PermissionsGuard } from '../../src/modules/identity/guards/permissions.guard.js';
import { AccessService } from '../../src/modules/identity/services/access.service.js';
import { TokenService } from '../../src/modules/identity/services/token.service.js';
import { ClinicalUsesController } from '../../src/modules/inventory/clinical-uses.controller.js';
import { ClinicalUsesService } from '../../src/modules/inventory/services/clinical-uses.service.js';

const userId = '123e4567-e89b-42d3-a456-426614174002';
const input = {
  appointmentId: '123e4567-e89b-42d3-a456-426614174000',
  productId: '123e4567-e89b-42d3-a456-426614174001',
  quantity: 3,
};
const URL = '/api/v1/inventory/clinical-uses';

describe('HTTP de salidas por uso clínico (HU-07)', () => {
  let app: INestApplication;
  let currentRole: string;
  const clinicalUses = { register: vi.fn(), listConsultations: vi.fn() };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ClinicalUsesController],
      providers: [
        JwtAuthGuard, PermissionsGuard,
        { provide: ClinicalUsesService, useValue: clinicalUses },
        { provide: TokenService, useValue: { verify: vi.fn(async () => userId) } },
        { provide: AccessService, useValue: {
          findActiveUser: vi.fn(async () => ({ id: userId, personId: 'person-1' })),
          getPermissionKeys: vi.fn(async () => new Set(ROLES.find(({ name }) => name === currentRole)?.permissions ?? [])),
        } },
      ],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    currentRole = 'veterinarian';
    clinicalUses.register.mockResolvedValue({ product: { stock: 37 } });
    clinicalUses.listConsultations.mockResolvedValue([]);
  });
  afterAll(async () => app?.close());

  const post = (body: object = input) => request(app.getHttpServer()).post(URL).set('Authorization', 'Bearer t').send(body);
  const get = () => request(app.getHttpServer()).get(`${URL}/consultations`).set('Authorization', 'Bearer t');

  it('el Veterinario registra la salida y el servidor determina el responsable', async () => {
    const response = await post().expect(201);
    expect(response.body.message).toBe('Salida por uso clínico registrada correctamente');
    expect(clinicalUses.register).toHaveBeenCalledWith(input, userId);
  });

  it('el Veterinario consulta las consultas disponibles', async () => {
    await get().expect(200);
  });

  it.each(['manager', 'cashier', 'warehouse_keeper', 'veterinary_technician', 'receptionist', 'administrator', 'client'])(
    'el rol %s no puede registrar salidas clínicas', async (role) => {
      currentRole = role;
      await post().expect(403);
      await get().expect(403);
      expect(clinicalUses.register).not.toHaveBeenCalled();
    },
  );

  it('exige sesión iniciada', async () => {
    await request(app.getHttpServer()).post(URL).send(input).expect(401);
    await request(app.getHttpServer()).get(`${URL}/consultations`).expect(401);
  });

  it('impide elegir el lote o el responsable desde el cuerpo', async () => {
    await post({ ...input, batchId: 'otro' }).expect(400);
    await post({ ...input, userId: 'otro' }).expect(400);
    expect(clinicalUses.register).not.toHaveBeenCalled();
  });
});
