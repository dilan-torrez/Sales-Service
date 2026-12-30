import { MigrationInterface, QueryRunner } from 'typeorm';

export class ProductCorrelatives1798055495283 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
CREATE TABLE sales.product_correlatives (
  id                  bigserial PRIMARY KEY,
  unit_institution_id int NOT NULL,
  product_code        varchar(20) NOT NULL,
  correlative_number  bigint NOT NULL DEFAULT 0,
  CONSTRAINT chk_product_correlatives_number CHECK (correlative_number >= 0),
  CONSTRAINT uq_product_correlatives_unit_code
    UNIQUE (unit_institution_id, product_code)
);

-- Backfill para bases que ya tengan ventas pagadas.
INSERT INTO sales.product_correlatives
  (unit_institution_id, product_code, correlative_number)
SELECT
  s.unit_institution_id,
  p.code,
  COUNT(*)::bigint
FROM sales.sales s
INNER JOIN sales.products p ON p.id = s.product_id
WHERE s.state = 'PAGADO'
  AND s.deleted_at IS NULL
GROUP BY s.unit_institution_id, p.code
ON CONFLICT (unit_institution_id, product_code)
DO UPDATE SET correlative_number = EXCLUDED.correlative_number;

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

DROP TRIGGER IF EXISTS trg_increment_product_correlative ON sales.sales;
CREATE TRIGGER trg_increment_product_correlative
  AFTER INSERT OR UPDATE OF state ON sales.sales
  FOR EACH ROW EXECUTE FUNCTION sales.increment_product_correlative();
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
DROP TRIGGER IF EXISTS trg_increment_product_correlative ON sales.sales;
DROP FUNCTION IF EXISTS sales.increment_product_correlative();
DROP TABLE IF EXISTS sales.product_correlatives CASCADE;
    `);
  }
}
