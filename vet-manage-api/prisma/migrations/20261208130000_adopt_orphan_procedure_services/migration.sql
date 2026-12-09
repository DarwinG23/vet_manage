-- Adopta servicios canónicos huérfanos y fusiona duplicados ya vinculados.

DO $$
DECLARE
    procedure_row RECORD;
    canonical TEXT;
    orphan_id UUID;
    linked_id UUID;
BEGIN
    FOR procedure_row IN
        SELECT
            p."id",
            p."name",
            p."requires_hospitalization",
            p."is_active",
            pt."name" AS type_name
        FROM "procedures" p
        JOIN "procedure_types" pt ON pt."id" = p."procedure_type_id"
    LOOP
        canonical := LEFT(procedure_row."name" || ' (' || procedure_row.type_name || ')', 150);

        SELECT s."id" INTO orphan_id
        FROM "servicios" s
        WHERE s."nombre" = canonical AND s."procedure_id" IS NULL
        LIMIT 1;

        SELECT s."id" INTO linked_id
        FROM "servicios" s
        WHERE s."procedure_id" = procedure_row."id"
        LIMIT 1;

        IF orphan_id IS NOT NULL AND linked_id IS NULL THEN
            UPDATE "servicios"
            SET "procedure_id" = procedure_row."id",
                "estado" = procedure_row."is_active",
                "duracion_maxima_min" = CASE WHEN procedure_row."requires_hospitalization" THEN 120 ELSE 60 END,
                "actualizado_en" = CURRENT_TIMESTAMP
            WHERE "id" = orphan_id;

        ELSIF orphan_id IS NOT NULL AND linked_id IS NOT NULL THEN
            UPDATE "citas"
            SET "servicio_id" = linked_id,
                "actualizado_en" = CURRENT_TIMESTAMP
            WHERE "servicio_id" = orphan_id;

            UPDATE "solicitudes_espera"
            SET "servicio_id" = linked_id
            WHERE "servicio_id" = orphan_id;

            UPDATE "tarifas" t
            SET "servicio_id" = linked_id,
                "actualizado_en" = CURRENT_TIMESTAMP
            WHERE t."servicio_id" = orphan_id
              AND NOT EXISTS (
                  SELECT 1
                  FROM "tarifas" t2
                  WHERE t2."servicio_id" = linked_id
                    AND t2."sucursal_id" = t."sucursal_id"
                    AND t2."estado" = t."estado"
              );

            DELETE FROM "tarifas" WHERE "servicio_id" = orphan_id;
            DELETE FROM "servicios" WHERE "id" = orphan_id;

            UPDATE "servicios"
            SET "nombre" = canonical,
                "estado" = procedure_row."is_active",
                "duracion_maxima_min" = CASE WHEN procedure_row."requires_hospitalization" THEN 120 ELSE 60 END,
                "actualizado_en" = CURRENT_TIMESTAMP
            WHERE "id" = linked_id;
        END IF;
    END LOOP;
END $$;

UPDATE "servicios" s
SET "estado" = p."is_active",
    "actualizado_en" = CURRENT_TIMESTAMP
FROM "procedures" p
WHERE s."procedure_id" = p."id"
  AND s."estado" <> p."is_active";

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
