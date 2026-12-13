-- Existing movements remain unlinked; no historical sale details are inferred.
ALTER TABLE "inventory_movements" ADD COLUMN "sale_detail_id" UUID;

CREATE UNIQUE INDEX "inventory_movements_sale_detail_id_key" ON "inventory_movements"("sale_detail_id");

ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_sale_detail_id_fkey" FOREIGN KEY ("sale_detail_id") REFERENCES "sale_details"("id") ON DELETE SET NULL ON UPDATE CASCADE;
