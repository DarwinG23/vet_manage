-- Repara procedimientos del catálogo que aún no tienen servicio de agenda.
-- Cubre datos creados antes de la integración o fuera del flujo de registro.

DO $$
DECLARE
    procedure_row RECORD;
    service_id UUID;
    base_name TEXT;
    candidate TEXT;
    suffix INT;
BEGIN
    FOR procedure_row IN
        SELECT
            p."id",
            p."name",
            p."base_price",
            p."requires_hospitalization",
            p."is_active",
            pt."name" AS type_name
        FROM "procedures" p
        JOIN "procedure_types" pt ON pt."id" = p."procedure_type_id"
        WHERE NOT EXISTS (
            SELECT 1 FROM "servicios" s WHERE s."procedure_id" = p."id"
        )
    LOOP
        base_name := procedure_row."name" || ' (' || procedure_row.type_name || ')';
        candidate := LEFT(base_name, 150);
        suffix := 2;

        WHILE EXISTS (SELECT 1 FROM "servicios" s WHERE s."nombre" = candidate) LOOP
            candidate := LEFT(base_name, 150 - LENGTH(' #' || suffix)) || ' #' || suffix;
            suffix := suffix + 1;
        END LOOP;

        INSERT INTO "servicios" (
            "id",
            "nombre",
            "duracion_maxima_min",
            "estado",
            "procedure_id",
            "creado_en",
            "actualizado_en"
        )
        VALUES (
            gen_random_uuid(),
            candidate,
            CASE WHEN procedure_row."requires_hospitalization" THEN 120 ELSE 60 END,
            procedure_row."is_active",
            procedure_row."id",
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP
        )
        RETURNING "id" INTO service_id;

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
            service_id,
            b."id",
            procedure_row."base_price",
            CURRENT_TIMESTAMP,
            true,
            CURRENT_TIMESTAMP,
            CURRENT_TIMESTAMP
        FROM "sucursales" b
        WHERE b."estado" = true;
    END LOOP;

    -- El estado del servicio acompaña al del procedimiento.
    UPDATE "servicios" s
    SET "estado" = p."is_active",
        "actualizado_en" = CURRENT_TIMESTAMP
    FROM "procedures" p
    WHERE s."procedure_id" = p."id"
      AND s."estado" <> p."is_active";

    -- Completa tarifas activas para servicios de procedimientos ya vinculados.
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
END $$;
