import { createBrowserRouter, createRoutesFromElements, Navigate, Route, RouterProvider } from 'react-router-dom';
import { AppShell } from '../common/layouts/app-shell';
import { RequireAuth } from '../modules/auth/components/require-auth';
import { RequirePermission } from '../modules/auth/components/require-permission';
import { ChangePasswordPage } from '../modules/auth/pages/change-password-page';
import { ForgotPasswordPage } from '../modules/auth/pages/forgot-password-page';
import { LoginPage } from '../modules/auth/pages/login-page';
import { ResetPasswordPage } from '../modules/auth/pages/reset-password-page';
import { CATALOG_PERMISSIONS } from '../modules/catalogs/catalog-tabs';
import { CatalogsPage } from '../modules/catalogs/pages/catalogs-page';
import { ClientRegisterPage } from '../modules/clients/pages/client-register-page';
import { ClientsPage } from '../modules/clients/pages/clients-page';
import { DashboardPage } from '../modules/dashboard/pages/dashboard-page';
import { BatchDetailPage } from '../modules/inventory/pages/batch-detail-page';
import { BatchEntryPage } from '../modules/inventory/pages/batch-entry-page';
import { BatchWriteOffPage } from '../modules/inventory/pages/batch-write-off-page';
import { PromotionCreatePage } from '../modules/inventory/pages/promotion-create-page';
import { ClinicalUsePage } from '../modules/inventory/pages/clinical-use-page';
import { InventoryMovementsPage } from '../modules/inventory/pages/inventory-movements-page';
import { LowStockAlertsPage } from '../modules/inventory/pages/low-stock-alerts-page';
import { PatientsPage } from '../modules/pets/pages/patients-page';
import { CatalogPage } from '../modules/inventory/pages/catalog-page';
import { ProductDetailPage } from '../modules/inventory/pages/product-detail-page';
import { ProductFormPage } from '../modules/inventory/pages/product-form-page';
import { ProductsPage } from '../modules/inventory/pages/products-page';
import { RolePermissionsPage } from '../modules/roles/pages/role-permissions-page';
import { schedulingRoutes } from '../modules/scheduling/routes';
import { PurchaseOrderDetailPage } from '../modules/purchase-orders/pages/purchase-order-detail-page';
import { PurchaseOrderFormPage } from '../modules/purchase-orders/pages/purchase-order-form-page';
import { PurchaseOrderReceivePage } from '../modules/purchase-orders/pages/purchase-order-receive-page';
import { PurchaseOrdersPage } from '../modules/purchase-orders/pages/purchase-orders-page';
import { SupplierFormPage } from '../modules/suppliers/pages/supplier-form-page';
import { SuppliersPage } from '../modules/suppliers/pages/suppliers-page';
import { UsersPage } from '../modules/users/pages/users-page';
import { UserRegisterPage } from '../modules/users/pages/user-register-page';
import { UserRoleAssignmentPage } from '../modules/users/pages/user-role-assignment-page';
import { SalesPage } from '../modules/inventory/pages/sales-page';
import { SaleReturnPage } from '../modules/inventory/pages/sale-return-page';

function ComingSoonPage() {
  return <section className="empty-page"><span className="eyebrow">Módulo en preparación</span><h2>Esta sección será implementada por el equipo</h2><p>La arquitectura y el hot reload ya están listos para comenzar.</p></section>;
}

const router = createBrowserRouter(
  createRoutesFromElements(
    <>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/" element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route index element={<DashboardPage />} />
          <Route path="change-password" element={<ChangePasswordPage />} />
          <Route path="pets" element={<RequirePermission permission="pets:read"><PatientsPage /></RequirePermission>} />
          <Route path="catalogs" element={<RequirePermission permission={CATALOG_PERMISSIONS}><CatalogsPage /></RequirePermission>} />
          <Route path="clients" element={<RequirePermission permission="clients:read"><ClientsPage /></RequirePermission>} />
          <Route path="clients/new" element={<RequirePermission permission="clients:create"><ClientRegisterPage /></RequirePermission>} />
          <Route path="appointments" element={<ComingSoonPage />} />
          {schedulingRoutes}
          <Route path="inventory/products" element={<RequirePermission permission="inventory:read" message="No tiene permisos para acceder a esta opción"><ProductsPage /></RequirePermission>} />
          <Route path="inventory/low-stock-alerts" element={<RequirePermission permission="inventory:read" message="No tiene permisos para acceder a esta opción"><LowStockAlertsPage /></RequirePermission>} />
          <Route path="inventory/products/new" element={<RequirePermission permission="inventory:manage-products" message="No tiene permisos para acceder a esta opción"><ProductFormPage /></RequirePermission>} />
          <Route path="inventory/products/:id/edit" element={<RequirePermission permission="inventory:manage-products" message="No tiene permisos para acceder a esta opción"><ProductFormPage /></RequirePermission>} />
          <Route path="inventory/categories" element={<RequirePermission permission="inventory:read" message="No tiene permisos para acceder a esta opción"><CatalogPage type="category" /></RequirePermission>} />
          <Route path="inventory/brands" element={<RequirePermission permission="inventory:read" message="No tiene permisos para acceder a esta opción"><CatalogPage type="brand" /></RequirePermission>} />
          <Route path="inventory/products/:id" element={<RequirePermission permission="inventory:read" message="No tiene permisos para acceder a esta opción"><ProductDetailPage /></RequirePermission>} />
          <Route path="inventory/batches/new" element={<RequirePermission permission="inventory:register-entry" message="No tiene permisos para acceder a esta opción"><BatchEntryPage /></RequirePermission>} />
          <Route path="inventory/batches/:id" element={<RequirePermission permission="inventory:read" message="No tiene permisos para acceder a esta opción"><BatchDetailPage /></RequirePermission>} />
          <Route path="inventory/promotions/new" element={<RequirePermission permission="inventory:configure-promotions" message="No tiene permisos para acceder a esta opción"><PromotionCreatePage /></RequirePermission>} />
          <Route path="inventory/write-offs/new" element={<RequirePermission permission="inventory:register-write-off" message="No tiene permisos para acceder a esta opción"><BatchWriteOffPage /></RequirePermission>} />
          <Route path="inventory/clinical-uses/new" element={<RequirePermission permission="inventory:register-clinical-use" message="No tiene permisos para acceder a esta opción"><ClinicalUsePage /></RequirePermission>} />
          <Route path="inventory/movements" element={<RequirePermission permission="inventory:read-reports" message="No tiene permisos para acceder a esta opción"><InventoryMovementsPage /></RequirePermission>} />
          <Route path="inventory/sales/new" element={<RequirePermission permission="inventory:register-exit" message="No tiene permisos para acceder a esta opción"><SalesPage /></RequirePermission>} />
          <Route path="inventory/sales" element={<RequirePermission permission="inventory:read" message="No tiene permisos para acceder a esta opción"><SalesPage historyOnly /></RequirePermission>} />
          <Route path="inventory/sale-returns/new" element={<RequirePermission permission="inventory:register-sale-return" message="No tiene permisos para acceder a esta opción"><SaleReturnPage /></RequirePermission>} />
          <Route path="inventory/suppliers" element={<RequirePermission permission="suppliers:read"><SuppliersPage /></RequirePermission>} />
          <Route path="inventory/suppliers/new" element={<RequirePermission permission="suppliers:create"><SupplierFormPage /></RequirePermission>} />
          <Route path="inventory/purchase-orders" element={<RequirePermission permission="purchase-orders:read"><PurchaseOrdersPage /></RequirePermission>} />
          <Route path="inventory/purchase-orders/new" element={<RequirePermission permission="purchase-orders:create"><PurchaseOrderFormPage /></RequirePermission>} />
          <Route path="inventory/purchase-orders/:id" element={<RequirePermission permission="purchase-orders:read"><PurchaseOrderDetailPage /></RequirePermission>} />
          <Route path="inventory/purchase-orders/:id/receive" element={<RequirePermission permission="purchase-orders:receive"><PurchaseOrderReceivePage /></RequirePermission>} />
          <Route path="inventory/suppliers/:id/edit" element={<RequirePermission permission="suppliers:read"><RequirePermission permission="suppliers:update"><SupplierFormPage /></RequirePermission></RequirePermission>} />
          <Route path="users" element={<RequirePermission permission="users:read"><UsersPage /></RequirePermission>} />
          <Route path="users/new" element={<RequirePermission permission="users:create"><UserRegisterPage /></RequirePermission>} />
          <Route path="users/:id/roles" element={<RequirePermission permission="users:assign-roles"><UserRoleAssignmentPage /></RequirePermission>} />
          <Route path="roles/permissions" element={<RequirePermission permission="roles:manage-permissions"><RolePermissionsPage /></RequirePermission>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Route>
    </>,
  ),
);

export function AppRouter() {
  return <RouterProvider router={router} />;
}
