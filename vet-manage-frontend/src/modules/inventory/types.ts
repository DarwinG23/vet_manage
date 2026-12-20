export type CatalogItem = {
  id: string;
  name: string;
  description?: string | null;
};

export type ProductSearchFilters = {
  categoryId?: string;
  brandId?: string;
  batchCode?: string;
};

export type InventoryCategory = CatalogItem & {
  vatRate: string | null;
};

export type Product = {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  unitPrice: string;
  stock: number;
  // Sellable availability is returned by the product listing, not every endpoint.
  sellableStock?: number;
  // HU-03: umbral de inventario bajo; null cuando aún no se configuró.
  minimumStock: number | null;
  category: CatalogItem;
  brand: CatalogItem;
  createdAt: string;
};

export type ProductBatch = {
  id: string;
  code: string;
  expirationDate: string;
  availableQuantity: number;
  expirationStatus: 'EXPIRED' | 'NOT_EXPIRED';
};

// El endpoint de detalle incluye la relación de lotes; el listado no la carga.
export type ProductDetail = Product & {
  updatedAt: string;
  batches: ProductBatch[];
};

export type ProductDraft = {
  name: string;
  description: string;
  unitPrice: string;
  category: { id?: string };
  brand: { id?: string };
  // Edición: cuando se incluye se guarda en la misma transacción que el producto.
  minimumStock?: number;
};

// El código no es parte del payload de creación ni del payload de edición.
export type ProductCreateDraft = ProductDraft;

// HU-02: datos que se envían para registrar la entrada de un lote.
export type BatchEntryDraft = {
  productId: string;
  code: string;
  expirationDate: string;
  initialQuantity: number;
};

export type BatchEntryResult = {
  batch: {
    id: string;
    productId: string;
    code: string;
    expirationDate: string;
    initialQuantity: number;
    availableQuantity: number;
  };
  product: { id: string; code: string; name: string; stock: number };
};

export type BatchDetail = {
  id: string;
  productId: string;
  code: string;
  expirationDate: string;
  initialQuantity: number;
  availableQuantity: number;
  product: { id: string; code: string; name: string; stock: number };
};

export type PromotionDraft = {
  batchId: string;
  percentage: string;
  startDate: string;
  endDate: string;
};

// The backend keeps batchId nullable for legacy unassigned rows. New HU-13
// promotions are always created with a batchId.
export type Promotion = {
  id: string;
  batchId: string | null;
  percentage: string;
  startDate: string;
  endDate: string;
  promotionalPrice: string;
};

export type InventoryMovementType = 'ENTRADA' | 'VENTA' | 'USO_CLINICO' | 'AJUSTE' | 'BAJA';

export type BatchInventoryMovement = {
  id: string;
  batchId: string;
  type: InventoryMovementType;
  quantity: number;
  stockBefore: number;
  stockAfter: number;
  reason: string | null;
  occurredAt: string;
  userId: string;
  userName: string;
};

export type BatchStockAdjustmentDraft = {
  newQuantity: number;
  reason: string;
};

export type BatchStockAdjustmentResult = Omit<BatchInventoryMovement, 'userName'> & {
  productStock: number;
};

export type ExpirationAlert = {
  lotId: string;
  productName: string;
  lotCode: string;
  expirationDate: string;
  availableQuantity: number;
  status: 'UPCOMING' | 'EXPIRED';
  label: 'Próximo a caducar' | 'Caducado';
};

export type ExpiredBatchesReportHistoryItem = {
  id: string;
  generatedAt: string;
  managerName: string;
  lotCount: number;
  totalUnits: number;
};

export type LowStockAlert = {
  id: string;
  code: string;
  name: string;
  availableStock: number;
  minimumStock: number;
};

export type BatchWriteOffDraft = {
  batchId: string;
  quantity: number;
  reason: 'Daño' | 'Pérdida' | 'Vencimiento';
  observation?: string;
};

export type InventoryMovement = {
  id: string;
  type: 'ENTRADA' | 'VENTA' | 'USO_CLINICO' | 'AJUSTE' | 'BAJA';
  quantity: number;
  reason: string;
  observation: string | null;
  previousBalance: number;
  resultingBalance: number;
  occurredAt: string;
  batch: { id: string; code: string; product: { id: string; code: string; name: string } };
  user: { id: string; firstName: string; lastName: string };
};

export type BatchWriteOffResult = {
  batch: { id: string; productId: string; availableQuantity: number };
  product: { id: string; stock: number };
  movement: InventoryMovement;
};

// HU-07: consulta (cita) en la que se utilizan productos.
export type Consultation = {
  id: string;
  number: number;
  date: string;
  patientName: string;
  veterinarianName: string;
};

export type ClinicalUseDraft = { appointmentId: string; productId: string; quantity: number };

export type ClinicalUseResult = {
  product: { id: string; stock: number };
  movement: Omit<InventoryMovement, 'observation'> & {
    consultation: Omit<Consultation, 'veterinarianName'> | null;
  };
};

export type InventoryMovementsPage = {
  items: InventoryMovement[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};
export type SaleDraft = { items: Array<{ productId: string; quantity: number }> };

export type ReturnableSaleItem = {
  saleDetailId: string;
  productId: string;
  productName: string;
  batchId: string;
  batchCode: string;
  soldQuantity: number;
  returnedQuantity: number;
  remainingQuantity: number;
};

export type SaleReturnDraft = {
  saleId: string;
  saleDetailId: string;
  quantity: number;
  reason: string;
  condition: 'Apto para venta' | 'No apto para venta';
};

export type SaleReturnResult = SaleReturnDraft & {
  id: string;
  remainingQuantity: number;
};

export type Sale = {
  id: string;
  total: string;
  createdAt: string;
  cashier: string;
  items: Array<{
    id: string;
    productId: string;
    productName: string;
    batchCode: string;
    quantity: number;
    unitPrice: string;
    subtotal: string;
    stockBefore?: number | null;
    stockAfter?: number | null;
  }>;
};
