-- HU-31: preserve each low-stock cycle independently from per-user read state.
CREATE TABLE "minimum_stock_alerts" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "product_code" VARCHAR(50) NOT NULL,
    "product_name" VARCHAR(150) NOT NULL,
    "stock_at_generation" INTEGER NOT NULL,
    "minimum_stock_at_generation" INTEGER NOT NULL,
    "recipient_count" INTEGER NOT NULL DEFAULT 0,
    "generated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),

    CONSTRAINT "minimum_stock_alerts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "minimum_stock_alerts_product_id_fkey"
      FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "minimum_stock_alerts_product_id_generated_at_idx"
  ON "minimum_stock_alerts"("product_id", "generated_at");

-- PostgreSQL enforces one active cycle per product while allowing resolved history.
CREATE UNIQUE INDEX "minimum_stock_alerts_one_active_per_product_key"
  ON "minimum_stock_alerts"("product_id") WHERE "resolved_at" IS NULL;

ALTER TABLE "notifications"
  ADD COLUMN "minimum_stock_alert_id" UUID,
  ADD CONSTRAINT "notifications_minimum_stock_alert_id_fkey"
    FOREIGN KEY ("minimum_stock_alert_id") REFERENCES "minimum_stock_alerts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "notifications_minimum_stock_alert_user_key"
  ON "notifications"("minimum_stock_alert_id", "user_id");

-- HU-31 delivery is limited to active Gerente/Bodeguero roles at generation time.
INSERT INTO "notification_types" (
  "id", "code", "name", "description", "rolesDestino", "is_active", "created_at", "updated_at"
)
VALUES (
  gen_random_uuid(),
  'LOW_STOCK',
  'Stock mínimo',
  'Alerta generada cuando las existencias de un producto alcanzan el mínimo configurado.',
  ARRAY['manager', 'warehouse_keeper']::TEXT[],
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("code") DO UPDATE SET
  "name" = EXCLUDED."name",
  "description" = EXCLUDED."description",
  "rolesDestino" = EXCLUDED."rolesDestino",
  "is_active" = true,
  "updated_at" = CURRENT_TIMESTAMP;
