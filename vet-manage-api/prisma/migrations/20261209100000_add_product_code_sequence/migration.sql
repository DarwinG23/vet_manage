-- Códigos nuevos PR-001, PR-002... se asignan desde el backend mediante esta
-- secuencia. El punto de partida continúa después de los códigos PR-numéricos
-- existentes; los códigos históricos con otros prefijos no se modifican.
CREATE SEQUENCE "product_code_seq" AS BIGINT START WITH 1 INCREMENT BY 1 NO CYCLE;

DO $$
DECLARE
    max_existing_code NUMERIC;
BEGIN
    SELECT MAX(SUBSTRING("code" FROM '^PR-([0-9]+)$')::NUMERIC)
    INTO max_existing_code
    FROM "products"
    WHERE "code" ~ '^PR-[0-9]+$';

    IF max_existing_code > 9223372036854775806 THEN
        RAISE EXCEPTION 'Los códigos PR numéricos existentes exceden la capacidad de product_code_seq';
    END IF;

    PERFORM setval(
        'product_code_seq'::regclass,
        GREATEST(COALESCE(max_existing_code, 0), 1)::BIGINT,
        COALESCE(max_existing_code, 0) >= 1
    );
END $$;
