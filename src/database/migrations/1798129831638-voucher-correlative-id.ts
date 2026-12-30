import { MigrationInterface, QueryRunner } from 'typeorm';

export class VoucherCorrelativeId1798129831638 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
DROP VIEW IF EXISTS sales.v_sales_with_correlatives;
DROP TRIGGER IF EXISTS trg_generate_voucher_code ON sales.vouchers;
DROP FUNCTION IF EXISTS sales.generate_voucher_code();

ALTER TABLE sales.vouchers
  ADD COLUMN voucher_correlative_id bigint;

UPDATE sales.vouchers v
SET voucher_correlative_id = vc.id
FROM sales.voucher_correlatives vc
WHERE vc.sale_id = v.sale_id;

DROP INDEX IF EXISTS sales.uq_vouchers_sale;
ALTER TABLE sales.vouchers
  DROP COLUMN sale_id;

ALTER TABLE sales.vouchers
  ALTER COLUMN voucher_correlative_id SET NOT NULL;
ALTER TABLE sales.vouchers
  ADD CONSTRAINT fk_vouchers_voucher_correlative
  FOREIGN KEY (voucher_correlative_id)
  REFERENCES sales.voucher_correlatives(id)
  ON DELETE RESTRICT;
ALTER TABLE sales.vouchers
  ADD CONSTRAINT uq_vouchers_voucher_correlative
  UNIQUE (voucher_correlative_id);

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
  SELECT s.state, p.price, vc.gestion, vc.correlative_number
    INTO sale_state, product_price, voucher_gestion, voucher_number
  FROM sales.voucher_correlatives vc
  INNER JOIN sales.sales s ON s.id = vc.sale_id
  INNER JOIN sales.products p ON p.id = s.product_id
  WHERE vc.id = NEW.voucher_correlative_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Correlativo de voucher % no encontrado',
      NEW.voucher_correlative_id;
  END IF;

  IF sale_state <> 'PAGADO'::sales.sale_state THEN
    RAISE EXCEPTION
      'El voucher solo se puede emitir para una venta pagada (correlativo %, estado %)',
      NEW.voucher_correlative_id, sale_state;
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
LEFT JOIN sales.vouchers v ON v.voucher_correlative_id = vc.id
WHERE s.deleted_at IS NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
DROP VIEW IF EXISTS sales.v_sales_with_correlatives;
DROP TRIGGER IF EXISTS trg_generate_voucher_code ON sales.vouchers;
DROP FUNCTION IF EXISTS sales.generate_voucher_code();

ALTER TABLE sales.vouchers
  ADD COLUMN sale_id bigint;

UPDATE sales.vouchers v
SET sale_id = vc.sale_id
FROM sales.voucher_correlatives vc
WHERE vc.id = v.voucher_correlative_id;

ALTER TABLE sales.vouchers
  DROP CONSTRAINT IF EXISTS uq_vouchers_voucher_correlative;
ALTER TABLE sales.vouchers
  DROP COLUMN voucher_correlative_id;

ALTER TABLE sales.vouchers
  ALTER COLUMN sale_id SET NOT NULL;
ALTER TABLE sales.vouchers
  ADD CONSTRAINT vouchers_sale_id_fkey
  FOREIGN KEY (sale_id) REFERENCES sales.sales(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX uq_vouchers_sale ON sales.vouchers (sale_id);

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
}
