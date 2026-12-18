export type NotificationPriority = 'CRITICA' | 'ALTA' | 'MEDIA' | 'BAJA';

export type NotificationEntityType = 'PRODUCT' | 'BATCH' | 'CATEGORY' | 'BRAND';

export type NotificationReadFilter = 'ALL' | 'UNREAD' | 'READ';

export type NotificationListOptions = {
  readStatus?: NotificationReadFilter;
  skip?: number;
  take?: number;
};

export type MinimumStockAlert = {
  id: string;
  status: 'ACTIVE' | 'RESOLVED';
  productCode: string;
  productName: string;
  stockAtGeneration: number;
  minimumStockAtGeneration: number;
  recipientCount: number;
  currentStock: number | null;
  currentMinimumStock: number | null;
  generatedAt: string;
  resolvedAt: string | null;
};

export type Notification = {
  id: string;
  type: { code: string; name: string };
  tipoEntidad: NotificationEntityType | string;
  entidadId: string;
  titulo: string;
  mensaje: string;
  detalle: string | null;
  prioridad: NotificationPriority;
  fechaEmitida: string;
  fechaLectura: string | null;
  leida: boolean;
  minimumStockAlert?: MinimumStockAlert | null;
};

export type RelatedRecord = {
  tipoEntidad: NotificationEntityType | string;
  entidadId: string;
  route: string;
};
