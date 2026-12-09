import { Injectable } from '@nestjs/common';
import { ProcedureAgendaPublisher } from '../../../procedures/services/procedure-agenda-publisher.service.js';
import { BranchRepository } from '../repositories/branch.repository.js';

@Injectable()
export class ListBranchesService {
  constructor(
    private readonly branches: BranchRepository,
    private readonly procedureAgenda: ProcedureAgendaPublisher,
  ) {}

  listBranches() {
    return this.branches.findActiveBranchesWithRooms();
  }

  async listServices() {
    // Repara procedimientos creados fuera del flujo de registro para que la
    // cita siempre vea el catálogo clínico integrado.
    await this.procedureAgenda.ensureAll();
    return this.branches.findActiveServices();
  }
}
