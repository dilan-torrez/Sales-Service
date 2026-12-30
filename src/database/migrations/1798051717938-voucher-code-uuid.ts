import { MigrationInterface, QueryRunner } from 'typeorm';

export class VoucherCodeUuid1798051717938 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
ALTER TABLE sales.vouchers
  ADD COLUMN uuid uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX uq_vouchers_uuid ON sales.vouchers (uuid);

ALTER TABLE sales.vouchers
  DROP CONSTRAINT IF EXISTS chk_vouchers_code;
ALTER TABLE sales.vouchers
  ADD CONSTRAINT chk_vouchers_code CHECK (
    code ~ '^VF-[0-9]{8}/[0-9]{4}$'
  );

CREATE OR REPLACE FUNCTION sales.generate_voucher_code()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  sale_state sales.sale_state;
  sale_gestion char(4);
  product_price numeric(12,2);
  next_number bigint;
  voucher_prefix varchar(10) := 'VF';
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
    VALUES (voucher_prefix, sale_gestion, 0)
    ON CONFLICT (prefix, gestion) DO NOTHING;

    UPDATE sales.voucher_sequences
       SET last_number = last_number + 1,
           updated_at = now()
     WHERE prefix = voucher_prefix
       AND gestion = sale_gestion
    RETURNING last_number INTO next_number;

    NEW.code := voucher_prefix || '-' || lpad(next_number::text, 8, '0') ||
                '/' || sale_gestion;
  END IF;

  IF NEW.amount IS NULL THEN
    NEW.amount := product_price;
  END IF;

  RETURN NEW;
END;
$$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
DROP INDEX IF EXISTS sales.uq_vouchers_uuid;
ALTER TABLE sales.vouchers
  DROP COLUMN IF EXISTS uuid;

ALTER TABLE sales.vouchers
  DROP CONSTRAINT IF EXISTS chk_vouchers_code;
ALTER TABLE sales.vouchers
  ADD CONSTRAINT chk_vouchers_code CHECK (
    code ~ '^[A-Z0-9]{2,6}-([0-9]{4}-[0-9]{6}|[0-9]{8}-[0-9]{4})$'
  );

CREATE OR REPLACE FUNCTION sales.generate_voucher_code()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  sale_state sales.sale_state;
  sale_gestion char(4);
  product_price numeric(12,2);
  next_number bigint;
  voucher_prefix varchar(10) := 'SAL';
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
    VALUES (voucher_prefix, sale_gestion, 0)
    ON CONFLICT (prefix, gestion) DO NOTHING;

    UPDATE sales.voucher_sequences
       SET last_number = last_number + 1,
           updated_at = now()
     WHERE prefix = voucher_prefix
       AND gestion = sale_gestion
    RETURNING last_number INTO next_number;

    NEW.code := voucher_prefix || '-' || sale_gestion || '-' ||
                lpad(next_number::text, 6, '0');
  END IF;

  IF NEW.amount IS NULL THEN
    NEW.amount := product_price;
  END IF;

  RETURN NEW;
END;
$$;
    `);
  }
}
