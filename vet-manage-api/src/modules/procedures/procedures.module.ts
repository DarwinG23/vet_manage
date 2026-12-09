import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/database/prisma/prisma.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { ProcedureAgendaModule } from './procedure-agenda.module.js';
import { ProceduresController } from './routes/procedures.controller.js';
import { ProceduresRepository } from './repositories/procedures.repository.js';
import { ChangeProcedureStatusService } from './services/change-procedure-status.service.js';
import { RegisterProcedureService } from './services/register-procedure.service.js';

@Module({
  imports: [PrismaModule, AuditModule, IdentityModule, ProcedureAgendaModule],
  controllers: [ProceduresController],
  providers: [ProceduresRepository, RegisterProcedureService, ChangeProcedureStatusService],
})
export class ProceduresModule {}
