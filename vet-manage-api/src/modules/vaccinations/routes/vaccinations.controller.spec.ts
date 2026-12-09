import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ApiException } from '../../../common/errors/api-exception.js';
import { success } from '../../../common/errors/api-response.js';
import { ROLES } from '../../../config/roles.catalog.js';
import { PERMISSIONS_METADATA } from '../../identity/decorators/require-permissions.decorator.js';
import { StaticVaccineCatalog } from '../catalog/vaccine-catalog.js';
import { RegisterVaccinationDto } from '../dtos/register-vaccination.dto.js';
import { UpdateVaccinationDto } from '../dtos/update-vaccination.dto.js';
import { ListVaccinesService } from '../services/list-vaccines.service.js';
import { VaccinationsController } from './vaccinations.controller.js';

function build() {
  const register = { register: vi.fn(async () => ({ message: 'Vacunación registrada exitosamente', vaccination: { id: 'v-1' } })) };
  const listPatient = { list: vi.fn(async () => [{ id: 'v-1' }]) };
  const update = { update: vi.fn(async () => ({ message: 'Vacunación actualizada correctamente', vaccination: { id: 'v-1' } })) };
  const changes = { list: vi.fn(async () => [{ id: 'c-1', field: 'lot' }]) };
  const controller = new VaccinationsController(
    register as never,
    listPatient as never,
    new ListVaccinesService(new StaticVaccineCatalog(), { findById: vi.fn(async () => ({ speciesName: 'Felino' })) } as never),
    update as never,
    changes as never,
  );
  return { controller, register, listPatient, update, changes };
}

const permissionsOf = (method: keyof VaccinationsController) =>
  Reflect.getMetadata(PERMISSIONS_METADATA, VaccinationsController.prototype[method]) as string[];

const globalPipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });

describe('VaccinationsController (HU-21)', () => {
  it('asigna los permisos de registro, edición y consulta', () => {
    expect(permissionsOf('register')).toEqual(['vaccinations:create']);
    expect(permissionsOf('vaccines')).toEqual(['vaccinations:create']);
    expect(permissionsOf('list')).toEqual(['vaccinations:read']);
    expect(permissionsOf('update')).toEqual(['vaccinations:update']);
    expect(permissionsOf('changes')).toEqual(['vaccinations:read']);
  });

  it('registra con el id del usuario de la sesión y responde 201 con el mensaje', async () => {
    const { controller, register } = build();

    const response = await controller.register('p1', { lot: 'A123' }, { user: { id: 'u-tec' } } as never);

    expect(register.register).toHaveBeenCalledWith('p1', { lot: 'A123' }, 'u-tec');
    expect(response).toEqual(success({ id: 'v-1' }, 'Vacunación registrada exitosamente', 201));
  });

  it('responde 401 sin usuario en la sesión', async () => {
    await expect(build().controller.register('p1', {}, {} as never)).rejects.toBeInstanceOf(ApiException);
  });

  it('devuelve la lista de vacunas con id, nombre y laboratorio', async () => {
    const response = await build().controller.vaccines();

    expect(response.data).toContainEqual({ id: 'static-rabia', name: 'Rabia', laboratory: 'Zoetis' });
    expect(response.data?.every((item) => Object.keys(item).length === 3)).toBe(true);
  });

  it.each([['appliedById'], ['createdAt'], ['laboratory']])('rechaza con 400 una petición que incluye %s (Esc. 8)', async (field) => {
    await expect(globalPipe.transform({ lot: 'A123', [field]: 'x' }, { type: 'body', metatype: RegisterVaccinationDto }))
      .rejects.toMatchObject({ status: 400 });
  });

  it('solo el Veterinario y el Técnico Veterinario registran vacunaciones', () => {
    const withCreate = ROLES
      .filter((role) => role.name !== 'superadmin' && role.permissions.includes('vaccinations:create'))
      .map((role) => role.name);
    expect(withCreate.sort()).toEqual(['veterinarian', 'veterinary_technician']);
  });

  it('edita con el id del usuario de la sesión y responde con el mensaje', async () => {
    const { controller, update } = build();

    const response = await controller.update('p1', 'v-1', { lot: 'B456' }, { user: { id: 'u-tec' } } as never);

    expect(update.update).toHaveBeenCalledWith('p1', 'v-1', { lot: 'B456' }, 'u-tec');
    expect(response).toEqual(success({ id: 'v-1' }, 'Vacunación actualizada correctamente'));
  });

  it('responde 401 al editar sin usuario en la sesión', async () => {
    await expect(build().controller.update('p1', 'v-1', {}, {} as never)).rejects.toBeInstanceOf(ApiException);
  });

  it('consulta el historial y responde con el mensaje', async () => {
    const { controller, changes } = build();

    const response = await controller.changes('p1', 'v-1');

    expect(changes.list).toHaveBeenCalledWith('p1', 'v-1');
    expect(response).toEqual(success([{ id: 'c-1', field: 'lot' }], 'Historial de cambios consultado correctamente'));
  });

  it.each([['appliedById'], ['createdAt'], ['id']])('rechaza con 400 una edición que incluye %s', async (field) => {
    await expect(globalPipe.transform({ lot: 'B456', [field]: 'x' }, { type: 'body', metatype: UpdateVaccinationDto }))
      .rejects.toMatchObject({ status: 400 });
  });
});
