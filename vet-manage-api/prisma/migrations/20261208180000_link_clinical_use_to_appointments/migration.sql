-- HU-07: vincula las salidas por uso clínico con la consulta (cita) en que se utilizó el producto.
ALTER TABLE "inventory_movements" ADD COLUMN "appointment_id" UUID;

CREATE INDEX "inventory_movements_appointment_id_idx" ON "inventory_movements"("appointment_id");

ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "citas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
