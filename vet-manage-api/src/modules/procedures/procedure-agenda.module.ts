import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/database/prisma/prisma.module.js';
import { ProcedureAgendaPublisher } from './services/procedure-agenda-publisher.service.js';

// Integración reutilizable entre el catálogo de procedimientos y la agenda.
@Module({
  imports: [PrismaModule],
  providers: [ProcedureAgendaPublisher],
  exports: [ProcedureAgendaPublisher],
})
export class ProcedureAgendaModule {}
