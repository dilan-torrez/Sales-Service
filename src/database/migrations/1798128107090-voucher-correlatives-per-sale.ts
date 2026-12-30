import { MigrationInterface, QueryRunner } from 'typeorm';

export class VoucherCorrelativesPerSale1798128107090 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
-- =========================================================================
-- voucher_correlatives: una fila por venta que calificó para voucher.
-- El correlativo se asigna por gestión cuando la venta pasa a PAGADO.
-- =========================================================================
DROP VIEW IF EXISTS sales.v_sales_with_correlatives;

DROP TRIGGER IF EXISTS trg_generate_voucher_code ON sales.vouchers;
DROP FUNCTION IF EXISTS sales.generate_voucher_code();
DROP TRIGGER IF EXISTS trg_register_voucher_correlative ON sales.vouchers;
DROP FUNCTION IF EXISTS sales.register_voucher_correlative();

DROP TABLE IF EXISTS sales.voucher_correlatives CASCADE;

CREATE TABLE sales.voucher_correlatives (
  id                  bigserial PRIMARY KEY,
  sale_id             bigint NOT NULL REFERENCES sales.sales(id) ON DELETE RESTRICT,
  gestion             char(4) NOT NULL,
  correlative_number  bigint NOT NULL,
  CONSTRAINT uq_voucher_correlatives_sale UNIQUE (sale_id),
  CONSTRAINT uq_voucher_correlatives_number
    UNIQUE (gestion, correlative_number),
  CONSTRAINT chk_voucher_correlatives_gestion CHECK (gestion ~ '^[0-9]{4}$'),
  CONSTRAINT chk_voucher_correlatives_number CHECK (correlative_number > 0)
);

-- Backfill para ventas pagadas existentes: una secuencia por gestión,
-- ordenada por id de venta.
INSERT INTO sales.voucher_correlatives
  (sale_id, gestion, correlative_number)
SELECT
  s.id,
  s.gestion,
  ROW_NUMBER() OVER (
    PARTITION BY s.gestion
    ORDER BY s.id
  )::bigint
FROM sales.sales s
WHERE s.state = 'PAGADO'
  AND s.deleted_at IS NULL;

CREATE OR REPLACE FUNCTION sales.assign_voucher_correlative()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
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
      PERFORM pg_advisory_xact_lock(
        hashtext('voucher_correlative:' || NEW.gestion)
      );

      SELECT COALESCE(MAX(correlative_number), 0) + 1
        INTO v_next
      FROM sales.voucher_correlatives
      WHERE gestion = NEW.gestion;

      INSERT INTO sales.voucher_correlatives
        (sale_id, gestion, correlative_number)
      VALUES (NEW.id, NEW.gestion, v_next)
      ON CONFLICT (sale_id) DO NOTHING;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assign_voucher_correlative ON sales.sales;
CREATE TRIGGER trg_assign_voucher_correlative
  AFTER INSERT OR UPDATE OF state ON sales.sales
  FOR EACH ROW EXECUTE FUNCTION sales.assign_voucher_correlative();

-- El voucher ya no calcula su propio número: copia gestión y correlativo
-- de la fila que se creó cuando la venta pasó a PAGADO.
CREATE OR REPLACE FUNCTION sales.generate_voucher_code()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  sale_state sales.sale_state;
  product_price numeric(12,2);
  voucher_gestion char(4);
  voucher_number bigint;
BEGIN
  SELECT s.state, p.price
    INTO sale_state, product_price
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

  SELECT vc.gestion, vc.correlative_number
    INTO voucher_gestion, voucher_number
  FROM sales.voucher_correlatives vc
  WHERE vc.sale_id = NEW.sale_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION
      'No existe correlativo de voucher para la venta %', NEW.sale_id;
  END IF;

  IF NEW.code IS NULL OR btrim(NEW.code) = '' THEN
    NEW.code := 'VF-' || lpad(voucher_number::text, 8, '0') ||
                '/' || voucher_gestion;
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

CREATE VIEW sales.v_sales_with_correlatives AS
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
  vc.gestion AS voucher_gestion,
  vc.correlative_number AS voucher_correlative_number,
  v.id AS voucher_id,
  v.uuid AS voucher_uuid,
  v.code AS voucher_code,
  v.amount AS voucher_amount
FROM sales.sales s
INNER JOIN sales.products p ON p.id = s.product_id
INNER JOIN sales.unit_institutions ui ON ui.id = s.unit_institution_id
LEFT JOIN sales.product_correlatives pc ON pc.sale_id = s.id
LEFT JOIN sales.voucher_correlatives vc ON vc.sale_id = s.id
LEFT JOIN sales.vouchers v ON v.sale_id = s.id
WHERE s.deleted_at IS NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
DROP VIEW IF EXISTS sales.v_sales_with_correlatives;

DROP TRIGGER IF EXISTS trg_generate_voucher_code ON sales.vouchers;
DROP FUNCTION IF EXISTS sales.generate_voucher_code();
DROP TRIGGER IF EXISTS trg_register_voucher_correlative ON sales.vouchers;
DROP FUNCTION IF EXISTS sales.register_voucher_correlative();

DROP TABLE IF EXISTS sales.voucher_correlatives CASCADE;

-- Restaurar la versión asociada a voucher.
CREATE TABLE sales.voucher_correlatives (
  prefix varchar(10) NOT NULL,
  gestion char(4) NOT NULL,
  correlative_number bigint NOT NULL,
  id bigserial PRIMARY KEY,
  voucher_id bigint NOT NULL REFERENCES sales.vouchers(id) ON DELETE RESTRICT,
  CONSTRAINT uq_voucher_correlatives_voucher UNIQUE (voucher_id),
  CONSTRAINT uq_voucher_correlatives_number
    UNIQUE (prefix, gestion, correlative_number),
  CONSTRAINT chk_voucher_correlatives_number CHECK (correlative_number >= 0)
);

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

DROP TRIGGER IF EXISTS trg_assign_voucher_correlative ON sales.sales;
DROP FUNCTION IF EXISTS sales.assign_voucher_correlative();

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

CREATE TRIGGER trg_register_voucher_correlative
  AFTER INSERT ON sales.vouchers
  FOR EACH ROW EXECUTE FUNCTION sales.register_voucher_correlative();

CREATE VIEW sales.v_sales_with_correlatives AS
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
}
