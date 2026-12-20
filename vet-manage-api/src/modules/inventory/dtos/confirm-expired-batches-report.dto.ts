import { IsUUID } from 'class-validator';

export class ConfirmExpiredBatchesReportDto {
  @IsUUID()
  confirmationId!: string;
}
