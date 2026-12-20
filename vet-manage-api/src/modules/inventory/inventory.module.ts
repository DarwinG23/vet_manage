import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/database/prisma/prisma.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { InventoryController } from './inventory.controller.js';
import { InventoryService } from './services/inventory.service.js';
import { InventoryMovementsController } from './inventory-movements.controller.js';
import { InventoryMovementsService } from './services/inventory-movements.service.js';
import { ClinicalUsesController } from './clinical-uses.controller.js';
import { ClinicalUsesService } from './services/clinical-uses.service.js';
import { SalesController } from '../sales/sales.controller.js';
import { SalesService } from '../sales/services/sales.service.js';
import { SaleReturnsController } from '../sales/sale-returns.controller.js';
import { SaleReturnsService } from '../sales/services/sale-returns.service.js';
import { PromotionsController } from './promotions.controller.js';
import { PromotionsService } from './services/promotions.service.js';
import { ExpiredBatchesReportController } from './expired-batches-report.controller.js';
import { ExpiredBatchesReportService } from './services/expired-batches-report.service.js';

@Module({
  imports: [PrismaModule, IdentityModule],
  controllers: [InventoryController, SalesController, SaleReturnsController, InventoryMovementsController, PromotionsController, ClinicalUsesController, ExpiredBatchesReportController],
  providers: [InventoryService, SalesService, SaleReturnsService, InventoryMovementsService, PromotionsService, ClinicalUsesService, ExpiredBatchesReportService],
})
export class InventoryModule {}
