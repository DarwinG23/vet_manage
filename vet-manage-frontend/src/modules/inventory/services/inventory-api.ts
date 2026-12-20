import { getBlobWithHeaders, getJson, patchJson, postJson } from '../../../infrastructure/api/http-client';
import { isApiResponse } from '../../../infrastructure/api/api-response';
import type { ReturnableSaleItem, SaleReturnDraft, SaleReturnResult } from '../types';
import type { BatchDetail, BatchEntryDraft, BatchEntryResult, BatchInventoryMovement, BatchStockAdjustmentDraft, BatchStockAdjustmentResult, BatchWriteOffDraft, BatchWriteOffResult, CatalogItem, ClinicalUseDraft, ClinicalUseResult, Consultation, ExpirationAlert, ExpiredBatchesReportHistoryItem, InventoryCategory, InventoryMovementsPage, LowStockAlert, Product, ProductCreateDraft, ProductDetail, ProductDraft, ProductSearchFilters, Promotion, PromotionDraft, Sale, SaleDraft } from '../types';

function parseLowStockAlerts(payload: unknown): LowStockAlert[] {
  if (!Array.isArray(payload)) throw new Error('La respuesta de alertas de stock no es válida');

  const ids = new Set<string>();
  const alerts: LowStockAlert[] = [];
  for (const item of payload) {
    if (typeof item !== 'object' || item === null) {
      throw new Error('La respuesta de alertas de stock no es válida');
    }
    const alert = item as Record<string, unknown>;
    const valid = typeof alert.id === 'string' && alert.id.trim().length > 0
      && typeof alert.code === 'string' && alert.code.trim().length > 0
      && typeof alert.name === 'string' && alert.name.trim().length > 0
      && Number.isSafeInteger(alert.availableStock) && Number(alert.availableStock) >= 0
      && Number.isSafeInteger(alert.minimumStock) && Number(alert.minimumStock) >= 0;
    if (!valid) throw new Error('La respuesta de alertas de stock no es válida');

    // Una respuesta inconsistente no debe hacer que se muestre un producto sin alerta.
    if (Number(alert.availableStock) > Number(alert.minimumStock) || ids.has(alert.id as string)) continue;
    ids.add(alert.id as string);
    alerts.push({
      id: alert.id as string,
      code: alert.code as string,
      name: alert.name as string,
      availableStock: alert.availableStock as number,
      minimumStock: alert.minimumStock as number,
    });
  }

  return alerts;
}

export const inventoryApi = {
  async downloadExpiredBatchesReport(): Promise<{ kind: 'pdf'; blob: Blob; confirmationId: string } | { kind: 'empty'; message: string }> {
    const response = await getBlobWithHeaders('/inventory/reports/expired-batches');
    const { blob } = response;
    if (blob.type.toLowerCase().includes('application/pdf')) {
      const confirmationId = response.headers.get('X-Expired-Batches-Confirmation-Id');
      if (!confirmationId) throw new Error('No se recibió la confirmación temporal del reporte.');
      return { kind: 'pdf', blob, confirmationId };
    }

    let payload: unknown;
    try {
      payload = JSON.parse(await blob.text());
    } catch {
      throw new Error('La respuesta del reporte no es válida.');
    }
    if (isApiResponse<null>(payload) && payload.success && payload.message === 'No hay lotes caducados con unidades disponibles') {
      return { kind: 'empty', message: payload.message };
    }
    if (isApiResponse<unknown>(payload) && !payload.success) throw new Error(payload.message);
    throw new Error('La respuesta del reporte no es válida.');
  },
  listExpiredBatchesReportHistory() {
    return getJson<ExpiredBatchesReportHistoryItem[]>('/inventory/reports/expired-batches/history');
  },
  confirmSavedExpiredBatchesReport(confirmationId: string) {
    return postJson<{ id: string }, { confirmationId: string }>(
      '/inventory/reports/expired-batches/history/confirm', { confirmationId },
    );
  },
  cancelPreparedExpiredBatchesReport(confirmationId: string) {
    return postJson<null, { confirmationId: string }>(
      '/inventory/reports/expired-batches/history/cancel', { confirmationId },
    );
  },
  registerBatchWriteOff(draft: BatchWriteOffDraft) {
    return postJson<BatchWriteOffResult, BatchWriteOffDraft>('/inventory/write-offs', draft);
  },
  // HU-07: productos utilizados durante una consulta.
  listConsultations() {
    return getJson<Consultation[]>('/inventory/clinical-uses/consultations');
  },
  registerClinicalUse(draft: ClinicalUseDraft) {
    return postJson<ClinicalUseResult, ClinicalUseDraft>('/inventory/clinical-uses', draft);
  },
  listMovements(page = 1, batchId?: string) {
    const query = new URLSearchParams({ page: String(page), pageSize: '20' });
    if (batchId) query.set('batchId', batchId);
    return getJson<InventoryMovementsPage>(`/inventory/movements?${query.toString()}`);
  },
  listProducts(search = '', filters: ProductSearchFilters = {}) {
    const query = new URLSearchParams();
    const normalizedSearch = search.trim();
    if (normalizedSearch) query.set('search', normalizedSearch);
    if (filters.categoryId) query.set('categoryId', filters.categoryId);
    if (filters.brandId) query.set('brandId', filters.brandId);
    if (filters.batchCode?.trim()) query.set('batchCode', filters.batchCode.trim());
    const suffix = query.size > 0 ? `?${query.toString()}` : '';
    return getJson<Product[]>(`/inventory/products${suffix}`);
  },
  listExpirationAlerts() {
    return getJson<ExpirationAlert[]>('/inventory/expiration-alerts');
  },
  // HU-04: el backend devuelve únicamente productos activos con stock <= mínimo.
  async listLowStockAlerts() {
    return parseLowStockAlerts(await getJson<unknown>('/inventory/low-stock-alerts'));
  },
  updateBatchExpiration(id: string, expirationDate: string) {
    return patchJson<{ lotId: string; expirationDate: string }, { expirationDate: string }>(
      `/inventory/batches/${id}/expiration-date`,
      { expirationDate },
    );
  },
  getProduct(id: string) {
    return getJson<ProductDetail>(`/inventory/products/${id}`);
  },
  getBatch(id: string) {
    return getJson<BatchDetail>(`/inventory/batches/${id}`);
  },
  listBatchMovements(id: string) {
    return getJson<BatchInventoryMovement[]>(`/inventory/batches/${id}/movements`);
  },
  createPromotion(draft: PromotionDraft) {
    return postJson<Promotion, PromotionDraft>('/inventory/promotions', draft);
  },
  listBatchPromotions(id: string) {
    return getJson<Promotion[]>(`/inventory/batches/${id}/promotions`);
  },
  adjustBatchStock(id: string, draft: BatchStockAdjustmentDraft) {
    return postJson<BatchStockAdjustmentResult, BatchStockAdjustmentDraft>(
      `/inventory/batches/${id}/adjustments`,
      draft,
    );
  },
  listCategories() {
    return getJson<InventoryCategory[]>('/inventory/categories');
  },
  listBrands() {
    return getJson<CatalogItem[]>('/inventory/brands');
  },
  createProduct(draft: ProductCreateDraft) {
    return postJson<Product, ProductCreateDraft>('/inventory/products', draft);
  },
  updateProduct(id: string, draft: ProductDraft, expectedUpdatedAt: string) {
    return patchJson<Product, ProductDraft & { expectedUpdatedAt: string }>(
      `/inventory/products/${id}`, { ...draft, expectedUpdatedAt },
    );
  },
  // HU-03: configura o actualiza solo el stock mínimo del producto.
  updateProductMinimumStock(id: string, minimumStock: number) {
    return patchJson<{ id: string; minimumStock: number }, { minimumStock: number }>(
      `/inventory/products/${id}/minimum-stock`,
      { minimumStock },
    );
  },
  createCategory(name: string) {
    return postJson<InventoryCategory, { name: string }>('/inventory/categories', { name });
  },
  updateCategory(id: string, input: { name: string; description?: string }) {
    return patchJson<InventoryCategory, { name: string; description?: string }>(`/inventory/categories/${id}`, input);
  },
  updateCategoryVat(id: string, vatRate: string) {
    return patchJson<InventoryCategory, { vatRate: string }>(`/inventory/categories/${id}/vat`, { vatRate });
  },
  createBrand(name: string) {
    return postJson<CatalogItem, { name: string }>('/inventory/brands', { name });
  },
  updateBrand(id: string, input: { name: string; description?: string }) {
    return patchJson<CatalogItem, { name: string; description?: string }>(`/inventory/brands/${id}`, input);
  },
  registerBatchEntry(draft: BatchEntryDraft) {
    return postJson<BatchEntryResult, BatchEntryDraft>('/inventory/batches', draft);
  },
  createSale(draft: SaleDraft) {
    return postJson<Sale, SaleDraft>('/inventory/sales', draft);
  },
  listSales() {
    return getJson<Sale[]>('/inventory/sales');
  },
  getReturnableItems(saleId: string) {
    return getJson<{ saleId: string; items: ReturnableSaleItem[] }>(
      `/inventory/sales/${encodeURIComponent(saleId)}/returnable-items`,
    );
  },
  registerSaleReturn(draft: SaleReturnDraft, requestId: string) {
    return postJson<SaleReturnResult, SaleReturnDraft>('/inventory/sale-returns', draft, { 'Idempotency-Key': requestId });
  },
};
