-- Link each clinical procedure to the agenda service that publishes it.

ALTER TABLE "servicios" ADD COLUMN "procedure_id" UUID;

CREATE UNIQUE INDEX "servicios_procedure_id_key" ON "servicios"("procedure_id");

ALTER TABLE "servicios" ADD CONSTRAINT "servicios_procedure_id_fkey" FOREIGN KEY ("procedure_id") REFERENCES "procedures"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill services for procedures registered before this migration.
INSERT INTO "servicios" (
    "id",
    "nombre",
    "duracion_maxima_min",
    "estado",
    "procedure_id",
    "creado_en",
    "actualizado_en"
)
SELECT
    gen_random_uuid(),
    p."name" || ' (' || pt."name" || ')',
    CASE WHEN p."requires_hospitalization" THEN 120 ELSE 60 END,
    p."is_active",
    p."id",
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "procedures" p
JOIN "procedure_types" pt ON pt."id" = p."procedure_type_id"
WHERE NOT EXISTS (
    SELECT 1 FROM "servicios" s WHERE s."procedure_id" = p."id"
)
ON CONFLICT ("nombre") DO NOTHING;

-- Backfill an active tariff per active branch so procedures can be scheduled.
INSERT INTO "tarifas" (
    "id",
    "servicio_id",
    "sucursal_id",
    "importe",
    "fecha_vigencia",
    "estado",
    "creado_en",
    "actualizado_en"
)
SELECT
    gen_random_uuid(),
    s."id",
    b."id",
    p."base_price",
    CURRENT_TIMESTAMP,
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "servicios" s
JOIN "procedures" p ON p."id" = s."procedure_id"
JOIN "sucursales" b ON b."estado" = true
WHERE NOT EXISTS (
    SELECT 1
    FROM "tarifas" t
    WHERE t."servicio_id" = s."id"
      AND t."sucursal_id" = b."id"
      AND t."estado" = true
);
