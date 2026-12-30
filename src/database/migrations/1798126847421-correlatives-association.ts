import { MigrationInterface, QueryRunner } from 'typeorm';

export class CorrelativesAssociation1798126847421 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
-- =========================================================================
-- voucher_correlatives: una fila por voucher, asociada al voucher
-- =========================================================================
DROP TRIGGER IF EXISTS trg_generate_voucher_code ON sales.vouchers;
DROP FUNCTION IF EXISTS sales.generate_voucher_code();
DROP TRIGGER IF EXISTS trg_register_voucher_correlative ON sales.vouchers;
DROP FUNCTION IF EXISTS sales.register_voucher_correlative();

ALTER TABLE sales.voucher_sequences RENAME TO voucher_correlatives;

DROP TRIGGER IF EXISTS trg_updated_at ON sales.voucher_correlatives;
ALTER TABLE sales.voucher_correlatives
  DROP CONSTRAINT IF EXISTS voucher_sequences_pkey;
ALTER TABLE sales.voucher_correlatives
  DROP CONSTRAINT IF EXISTS chk_voucher_sequences_last;
ALTER TABLE sales.voucher_correlatives
  DROP COLUMN IF EXISTS updated_at;
ALTER TABLE sales.voucher_correlatives
  RENAME COLUMN last_number TO correlative_number;

ALTER TABLE sales.voucher_correlatives
  ADD COLUMN id bigserial;
ALTER TABLE sales.voucher_correlatives
  ADD PRIMARY KEY (id);
ALTER TABLE sales.voucher_correlatives
  ADD COLUMN voucher_id bigint;

INSERT INTO sales.voucher_correlatives
  (voucher_id, prefix, gestion, correlative_number)
SELECT
  v.id,
  'VF',
  s.gestion,
  substring(v.code from '^VF-([0-9]{8})/')::bigint
FROM sales.vouchers v
INNER JOIN sales.sales s ON s.id = v.sale_id
WHERE v.code ~ '^VF-[0-9]{8}/[0-9]{4}$'
ON CONFLICT DO NOTHING;

ALTER TABLE sales.voucher_correlatives
  ALTER COLUMN voucher_id SET NOT NULL;
ALTER TABLE sales.voucher_correlatives
  ADD CONSTRAINT fk_voucher_correlatives_voucher
  FOREIGN KEY (voucher_id) REFERENCES sales.vouchers(id) ON DELETE RESTRICT;
ALTER TABLE sales.voucher_correlatives
  ADD CONSTRAINT uq_voucher_correlatives_voucher UNIQUE (voucher_id);
ALTER TABLE sales.voucher_correlatives
  ADD CONSTRAINT uq_voucher_correlatives_number
  UNIQUE (prefix, gestion, correlative_number);
ALTER TABLE sales.voucher_correlatives
  ADD CONSTRAINT chk_voucher_correlatives_number
  CHECK (correlative_number >= 0);

CREATE OR REPLACE FUNCTION sales.generate_voucher_code()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  sale_state sales.sale_state;
  sale_gestion char(4);
  product_price numeric(12,2);
  next_number bigint;
BEGIN
  SELECT s.state, s.gestion, p.price
    INTO sale_state, sale_gestion, product_price
  FROM sales.sales s
  INNER JOIN sales.products p ON p.id = s.product_id
  WHERE s.id = NEW.sale_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La venta % no existe', NEW.sale_id;
  END IF;

  IF sale_state <> 'PAGADO'::sales.sale_state THEN
    RAISE EXCEPTION
      'El voucher solo se puede emitir para una venta pagada (venta %, estado %)',
      NEW.sale_id, sale_state;
  END IF;

  IF NEW.code IS NULL OR btrim(NEW.code) = '' THEN
    PERFORM pg_advisory_xact_lock(
      hashtext('voucher_correlative:' || sale_gestion)
    );

    SELECT COALESCE(MAX(correlative_number), 0) + 1
      INTO next_number
    FROM sales.voucher_correlatives
    WHERE prefix = 'VF'
      AND gestion = sale_gestion;

    NEW.code := 'VF-' || lpad(next_number::text, 8, '0') ||
                '/' || sale_gestion;
  END IF;

  IF NEW.amount IS NULL THEN
    NEW.amount := product_price;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_generate_voucher_code ON sales.vouchers;
CREATE TRIGGER trg_generate_voucher_code
  BEFORE INSERT ON sales.vouchers
  FOR EACH ROW EXECUTE FUNCTION sales.generate_voucher_code();

CREATE OR REPLACE FUNCTION sales.register_voucher_correlative()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO sales.voucher_correlatives
    (voucher_id, prefix, gestion, correlative_number)
  SELECT
    NEW.id,
    'VF',
    s.gestion,
    substring(NEW.code from '^VF-([0-9]{8})/')::bigint
  FROM sales.sales s
  WHERE s.id = NEW.sale_id
  ON CONFLICT (voucher_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_register_voucher_correlative ON sales.vouchers;
CREATE TRIGGER trg_register_voucher_correlative
  AFTER INSERT ON sales.vouchers
  FOR EACH ROW EXECUTE FUNCTION sales.register_voucher_correlative();

-- =========================================================================
-- product_correlatives: una fila por venta pagada, asociada a sale/product/unit
-- =========================================================================
DROP TRIGGER IF EXISTS trg_increment_product_correlative ON sales.sales;
DROP FUNCTION IF EXISTS sales.increment_product_correlative();
DROP TABLE IF EXISTS sales.product_correlatives CASCADE;

CREATE TABLE sales.product_correlatives (
  id                  bigserial PRIMARY KEY,
  sale_id             bigint NOT NULL REFERENCES sales.sales(id) ON DELETE RESTRICT,
  product_id          int NOT NULL REFERENCES sales.products(id) ON DELETE RESTRICT,
  product_code        varchar(20) NOT NULL,
  unit_institution_id int NOT NULL REFERENCES sales.unit_institutions(id) ON DELETE RESTRICT,
  correlative_number  bigint NOT NULL,
  CONSTRAINT uq_product_correlatives_sale UNIQUE (sale_id),
  CONSTRAINT uq_product_correlatives_number
    UNIQUE (unit_institution_id, product_code, correlative_number),
  CONSTRAINT chk_product_correlatives_number CHECK (correlative_number > 0)
);

INSERT INTO sales.product_correlatives
  (sale_id, product_id, product_code, unit_institution_id, correlative_number)
SELECT
  s.id,
  s.product_id,
  p.code,
  s.unit_institution_id,
  ROW_NUMBER() OVER (
    PARTITION BY s.unit_institution_id, p.code
    ORDER BY s.id
  )::bigint
FROM sales.sales s
INNER JOIN sales.products p ON p.id = s.product_id
WHERE s.state = 'PAGADO'
  AND s.deleted_at IS NULL;

CREATE OR REPLACE FUNCTION sales.assign_product_correlative()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_product_code varchar(20);
  v_next bigint;
  v_assign boolean := false;
BEGIN
  IF NEW.state = 'PAGADO'::sales.sale_state THEN
    IF TG_OP = 'INSERT' THEN
      v_assign := true;
    ELSIF OLD.state IS DISTINCT FROM NEW.state THEN
      v_assign := true;
    END IF;

    IF v_assign THEN
      SELECT p.code INTO v_product_code
      FROM sales.products p
      WHERE p.id = NEW.product_id;

      IF v_product_code IS NULL THEN
        RAISE EXCEPTION 'Producto % no encontrado para la venta %',
          NEW.product_id, NEW.id;
      END IF;

      PERFORM pg_advisory_xact_lock(
        hashtext('product_correlative:' ||
                 NEW.unit_institution_id::text || ':' || v_product_code)
      );

      SELECT COALESCE(MAX(correlative_number), 0) + 1
        INTO v_next
      FROM sales.product_correlatives
      WHERE unit_institution_id = NEW.unit_institution_id
        AND product_code = v_product_code;

      INSERT INTO sales.product_correlatives
        (sale_id, product_id, product_code, unit_institution_id, correlative_number)
      VALUES
        (NEW.id, NEW.product_id, v_product_code, NEW.unit_institution_id, v_next)
      ON CONFLICT (sale_id) DO NOTHING;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assign_product_correlative ON sales.sales;
CREATE TRIGGER trg_assign_product_correlative
  AFTER INSERT OR UPDATE OF state ON sales.sales
  FOR EACH ROW EXECUTE FUNCTION sales.assign_product_correlative();

-- =========================================================================
-- Vistas de consulta
-- =========================================================================
DROP VIEW IF EXISTS sales.v_product_sales_by_unit;
CREATE VIEW sales.v_product_sales_by_unit AS
SELECT
  s.unit_institution_id,
  ui.name AS unit_institution_name,
  p.code AS product_code,
  p.name AS product_name,
  s.currency_type_id,
  ct.shortname AS currency_shortname,
  s.gestion,
  COUNT(*)::bigint AS sales_count,
  SUM(p.price) AS total_amount,
  MAX(pc.correlative_number) AS last_product_correlative
FROM sales.sales s
INNER JOIN sales.products p ON p.id = s.product_id
INNER JOIN sales.unit_institutions ui ON ui.id = s.unit_institution_id
INNER JOIN sales.currency_types ct ON ct.id = s.currency_type_id
LEFT JOIN sales.product_correlatives pc ON pc.sale_id = s.id
WHERE s.deleted_at IS NULL
  AND s.state = 'PAGADO'
GROUP BY
  s.unit_institution_id,
  ui.name,
  p.code,
  p.name,
  s.currency_type_id,
  ct.shortname,
  s.gestion;

CREATE OR REPLACE VIEW sales.v_sales_with_correlatives AS
SELECT
  s.id AS sale_id,
  s.code AS sale_code,
  s.state,
  s.gestion,
  s.product_id,
  p.code AS product_code,
  p.name AS product_name,
  p.price AS product_price,
  s.unit_institution_id,
  ui.name AS unit_institution_name,
  pc.correlative_number AS product_correlative_number,
  v.id AS voucher_id,
  v.uuid AS voucher_uuid,
  v.code AS voucher_code,
  v.amount AS voucher_amount,
  vc.correlative_number AS voucher_correlative_number
FROM sales.sales s
INNER JOIN sales.products p ON p.id = s.product_id
INNER JOIN sales.unit_institutions ui ON ui.id = s.unit_institution_id
LEFT JOIN sales.product_correlatives pc ON pc.sale_id = s.id
LEFT JOIN sales.vouchers v ON v.sale_id = s.id
LEFT JOIN sales.voucher_correlatives vc ON vc.voucher_id = v.id
WHERE s.deleted_at IS NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
DROP VIEW IF EXISTS sales.v_sales_with_correlatives;

-- Restaurar el contador anterior de vouchers.
CREATE TABLE sales.voucher_sequences (
  prefix varchar(10) NOT NULL,
  gestion char(4) NOT NULL,
  last_number bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (prefix, gestion),
  CONSTRAINT chk_voucher_sequences_gestion CHECK (gestion ~ '^[0-9]{4}$'),
  CONSTRAINT chk_voucher_sequences_last CHECK (last_number >= 0)
);
INSERT INTO sales.voucher_sequences (prefix, gestion, last_number)
SELECT prefix, gestion, MAX(correlative_number)
FROM sales.voucher_correlatives
GROUP BY prefix, gestion
ON CONFLICT (prefix, gestion) DO UPDATE SET last_number = EXCLUDED.last_number;

DROP TRIGGER IF EXISTS trg_register_voucher_correlative ON sales.vouchers;
DROP FUNCTION IF EXISTS sales.register_voucher_correlative();
DROP TRIGGER IF EXISTS trg_generate_voucher_code ON sales.vouchers;
DROP FUNCTION IF EXISTS sales.generate_voucher_code();

CREATE OR REPLACE FUNCTION sales.generate_voucher_code()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  sale_state sales.sale_state;
  sale_gestion char(4);
  product_price numeric(12,2);
  next_number bigint;
BEGIN
  SELECT s.state, s.gestion, p.price
    INTO sale_state, sale_gestion, product_price
  FROM sales.sales s
  INNER JOIN sales.products p ON p.id = s.product_id
  WHERE s.id = NEW.sale_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La venta % no existe', NEW.sale_id;
  END IF;

  IF sale_state <> 'PAGADO'::sales.sale_state THEN
    RAISE EXCEPTION
      'El voucher solo se puede emitir para una venta pagada (venta %, estado %)',
      NEW.sale_id, sale_state;
  END IF;

  IF NEW.code IS NULL OR btrim(NEW.code) = '' THEN
    INSERT INTO sales.voucher_sequences (prefix, gestion, last_number)
    VALUES ('VF', sale_gestion, 0)
    ON CONFLICT (prefix, gestion) DO NOTHING;

    UPDATE sales.voucher_sequences
       SET last_number = last_number + 1,
           updated_at = now()
     WHERE prefix = 'VF'
       AND gestion = sale_gestion
    RETURNING last_number INTO next_number;

    NEW.code := 'VF-' || lpad(next_number::text, 8, '0') ||
                '/' || sale_gestion;
  END IF;

  IF NEW.amount IS NULL THEN
    NEW.amount := product_price;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_generate_voucher_code
  BEFORE INSERT ON sales.vouchers
  FOR EACH ROW EXECUTE FUNCTION sales.generate_voucher_code();

DROP TABLE IF EXISTS sales.voucher_correlatives CASCADE;

DROP TRIGGER IF EXISTS trg_assign_product_correlative ON sales.sales;
DROP FUNCTION IF EXISTS sales.assign_product_correlative();

ALTER TABLE sales.product_correlatives RENAME TO product_correlatives_v7;

CREATE TABLE sales.product_correlatives (
  id bigserial PRIMARY KEY,
  unit_institution_id int NOT NULL,
  product_code varchar(20) NOT NULL,
  correlative_number bigint NOT NULL DEFAULT 0,
  CONSTRAINT chk_product_correlatives_number CHECK (correlative_number >= 0),
  CONSTRAINT uq_product_correlatives_unit_code
    UNIQUE (unit_institution_id, product_code)
);
INSERT INTO sales.product_correlatives
  (unit_institution_id, product_code, correlative_number)
SELECT unit_institution_id, product_code, MAX(correlative_number)
FROM sales.product_correlatives_v7
GROUP BY unit_institution_id, product_code;
DROP TABLE IF EXISTS sales.product_correlatives_v7 CASCADE;

CREATE OR REPLACE FUNCTION sales.increment_product_correlative()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_product_code varchar(20);
  v_assign boolean := false;
BEGIN
  IF NEW.state = 'PAGADO'::sales.sale_state THEN
    IF TG_OP = 'INSERT' THEN
      v_assign := true;
    ELSIF OLD.state IS DISTINCT FROM NEW.state THEN
      v_assign := true;
    END IF;

    IF v_assign THEN
      SELECT p.code INTO v_product_code
      FROM sales.products p
      WHERE p.id = NEW.product_id;

      IF v_product_code IS NULL THEN
        RAISE EXCEPTION 'Producto % no encontrado para la venta %',
          NEW.product_id, NEW.id;
      END IF;

      INSERT INTO sales.product_correlatives
        (unit_institution_id, product_code, correlative_number)
      VALUES (NEW.unit_institution_id, v_product_code, 1)
      ON CONFLICT (unit_institution_id, product_code)
      DO UPDATE SET
        correlative_number = sales.product_correlatives.correlative_number + 1;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_increment_product_correlative
  AFTER INSERT OR UPDATE OF state ON sales.sales
  FOR EACH ROW EXECUTE FUNCTION sales.increment_product_correlative();

DROP VIEW IF EXISTS sales.v_product_sales_by_unit;
CREATE VIEW sales.v_product_sales_by_unit AS
SELECT
  s.unit_institution_id,
  ui.name AS unit_institution_name,
  p.code AS product_code,
  p.name AS product_name,
  s.currency_type_id,
  ct.shortname AS currency_shortname,
  s.gestion,
  COUNT(*)::bigint AS sales_count,
  SUM(p.price) AS total_amount
FROM sales.sales s
INNER JOIN sales.products p ON p.id = s.product_id
INNER JOIN sales.unit_institutions ui ON ui.id = s.unit_institution_id
INNER JOIN sales.currency_types ct ON ct.id = s.currency_type_id
WHERE s.deleted_at IS NULL
  AND s.state = 'PAGADO'
GROUP BY
  s.unit_institution_id,
  ui.name,
  p.code,
  p.name,
  s.currency_type_id,
  ct.shortname,
  s.gestion;
    `);
  }
}
