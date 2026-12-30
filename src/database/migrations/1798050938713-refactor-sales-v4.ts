import { MigrationInterface, QueryRunner } from 'typeorm';

export class RefactorSalesV41798050938713 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
-- Fuera la auditoría de estados: la venta ya no usa sale_events.
DROP TRIGGER IF EXISTS trg_log_sale_created ON sales.sales;
DROP TRIGGER IF EXISTS trg_log_sale_state_change ON sales.sales;
DROP FUNCTION IF EXISTS sales.log_sale_created();
DROP FUNCTION IF EXISTS sales.log_sale_state_change();
DROP TABLE IF EXISTS sales.sale_events CASCADE;

-- Productos versionados: el precio cambia creando otra fila y marcando la
-- anterior como is_valid = false. Solo puede haber una versión vigente.
ALTER TABLE sales.products
  ADD COLUMN is_valid boolean NOT NULL DEFAULT true;

DROP INDEX IF EXISTS sales.uq_products_code;
CREATE UNIQUE INDEX uq_products_code_valid
  ON sales.products (code) WHERE is_valid;
CREATE UNIQUE INDEX uq_products_name_valid
  ON sales.products (name) WHERE is_valid;

-- La venta ya no guarda price: el precio histórico queda en products.
ALTER TABLE sales.sales
  DROP CONSTRAINT IF EXISTS chk_sales_price;
ALTER TABLE sales.sales
  DROP COLUMN IF EXISTS price;

-- Reemplazo de affiliate_* por los datos de la persona.
ALTER TABLE sales.sales
  DROP COLUMN IF EXISTS affiliate_id;
ALTER TABLE sales.sales
  ADD COLUMN person_nup varchar(30) NOT NULL;

ALTER TABLE sales.sales
  RENAME COLUMN affiliate_account_number TO person_account_number;
ALTER TABLE sales.sales
  RENAME COLUMN affiliate_identity_card TO person_identity_card;
ALTER TABLE sales.sales
  RENAME COLUMN affiliate_phone TO person_phone;
ALTER TABLE sales.sales
  RENAME COLUMN affiliate_name TO person_full_name;

-- El voucher ya no usa el código de la venta. Se numera por gestión cuando
-- recién se emite (venta pagada), con formato SAL-YYYY-NNNNNN.
DROP TRIGGER IF EXISTS trg_populate_voucher_from_sale ON sales.vouchers;
DROP FUNCTION IF EXISTS sales.populate_voucher_from_sale();

CREATE TABLE sales.voucher_sequences (
  prefix       varchar(10) NOT NULL,
  gestion      char(4) NOT NULL,
  last_number  bigint NOT NULL DEFAULT 0,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (prefix, gestion),
  CONSTRAINT chk_voucher_sequences_gestion CHECK (gestion ~ '^[0-9]{4}$'),
  CONSTRAINT chk_voucher_sequences_last CHECK (last_number >= 0)
);

DROP TRIGGER IF EXISTS trg_updated_at ON sales.voucher_sequences;
CREATE TRIGGER trg_updated_at
  BEFORE UPDATE ON sales.voucher_sequences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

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

DROP TRIGGER IF EXISTS trg_generate_voucher_code ON sales.vouchers;
CREATE TRIGGER trg_generate_voucher_code
  BEFORE INSERT ON sales.vouchers
  FOR EACH ROW EXECUTE FUNCTION sales.generate_voucher_code();

ALTER TABLE sales.vouchers
  DROP CONSTRAINT IF EXISTS chk_vouchers_code;
ALTER TABLE sales.vouchers
  ADD CONSTRAINT chk_vouchers_code CHECK (
    code ~ '^[A-Z0-9]{2,6}-([0-9]{4}-[0-9]{6}|[0-9]{8}-[0-9]{4})$'
  );

-- Reporte base: productos vendidos por unidad. No se guardan contadores
-- manuales; se calculan desde las ventas pagadas.
CREATE OR REPLACE VIEW sales.v_product_sales_by_unit AS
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

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
DROP VIEW IF EXISTS sales.v_product_sales_by_unit;
DROP TRIGGER IF EXISTS trg_generate_voucher_code ON sales.vouchers;
DROP FUNCTION IF EXISTS sales.generate_voucher_code();
DROP TABLE IF EXISTS sales.voucher_sequences CASCADE;

ALTER TABLE sales.vouchers
  DROP CONSTRAINT IF EXISTS chk_vouchers_code;
ALTER TABLE sales.vouchers
  ADD CONSTRAINT chk_vouchers_code CHECK (
    code ~ '^VF-[0-9]{8}-[0-9]{4}$'
  );

ALTER TABLE sales.sales
  RENAME COLUMN person_account_number TO affiliate_account_number;
ALTER TABLE sales.sales
  RENAME COLUMN person_identity_card TO affiliate_identity_card;
ALTER TABLE sales.sales
  RENAME COLUMN person_phone TO affiliate_phone;
ALTER TABLE sales.sales
  RENAME COLUMN person_full_name TO affiliate_name;

ALTER TABLE sales.sales
  DROP COLUMN IF EXISTS person_nup;
ALTER TABLE sales.sales
  ADD COLUMN affiliate_id int NOT NULL;
ALTER TABLE sales.sales
  ADD COLUMN price numeric(12,2);
ALTER TABLE sales.sales
  ALTER COLUMN price SET NOT NULL;
ALTER TABLE sales.sales
  ADD CONSTRAINT chk_sales_price CHECK (price > 0);

DROP INDEX IF EXISTS sales.uq_products_code_valid;
DROP INDEX IF EXISTS sales.uq_products_name_valid;
ALTER TABLE sales.products
  DROP COLUMN is_valid;
CREATE UNIQUE INDEX uq_products_code
  ON sales.products (code);

DROP TRIGGER IF EXISTS trg_populate_voucher_from_sale ON sales.vouchers;
DROP FUNCTION IF EXISTS sales.populate_voucher_from_sale();
CREATE OR REPLACE FUNCTION sales.populate_voucher_from_sale()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  sale_code varchar(30);
  sale_price numeric(12,2);
BEGIN
  SELECT code, price INTO sale_code, sale_price
  FROM sales.sales
  WHERE id = NEW.sale_id;

  IF sale_code IS NULL THEN
    RAISE EXCEPTION 'La venta % no existe', NEW.sale_id;
  END IF;

  IF NEW.code IS NULL OR btrim(NEW.code) = '' THEN
    NEW.code := sale_code;
  END IF;

  IF NEW.amount IS NULL THEN
    NEW.amount := sale_price;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_populate_voucher_from_sale ON sales.vouchers;
CREATE TRIGGER trg_populate_voucher_from_sale
  BEFORE INSERT ON sales.vouchers
  FOR EACH ROW EXECUTE FUNCTION sales.populate_voucher_from_sale();

CREATE TABLE sales.sale_events (
  id              bigserial PRIMARY KEY,
  event_id        uuid NOT NULL DEFAULT gen_random_uuid(),
  sale_id         bigint NOT NULL REFERENCES sales.sales(id) ON DELETE RESTRICT,
  from_state      sales.sale_state,
  to_state        sales.sale_state NOT NULL,
  reason          varchar(255),
  actor           varchar(100) NOT NULL DEFAULT 'system',
  correlation_id  uuid NOT NULL DEFAULT gen_random_uuid(),
  payload         jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_sale_events_event_id ON sales.sale_events (event_id);
CREATE INDEX idx_sale_events_sale ON sales.sale_events (sale_id, created_at);
CREATE INDEX idx_sale_events_correlation ON sales.sale_events (correlation_id);

CREATE OR REPLACE FUNCTION sales.log_sale_state_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.state IS DISTINCT FROM OLD.state THEN
    INSERT INTO sales.sale_events (
      sale_id, from_state, to_state, reason, actor, correlation_id
    )
    VALUES (
      OLD.id,
      OLD.state,
      NEW.state,
      NULLIF(current_setting('app.reason', true), ''),
      COALESCE(NULLIF(current_setting('app.actor', true), ''), 'system'),
      COALESCE(NULLIF(current_setting('app.correlation_id', true), '')::uuid, gen_random_uuid())
    );
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION sales.log_sale_created()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO sales.sale_events (
    sale_id, from_state, to_state, reason, actor, correlation_id
  )
  VALUES (
    NEW.id,
    NULL,
    NEW.state,
    'SALE_CREATED',
    COALESCE(NULLIF(current_setting('app.actor', true), ''), NEW.created_by),
    COALESCE(NULLIF(current_setting('app.correlation_id', true), '')::uuid, gen_random_uuid())
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_log_sale_created ON sales.sales;
CREATE TRIGGER trg_log_sale_created
  AFTER INSERT ON sales.sales
  FOR EACH ROW EXECUTE FUNCTION sales.log_sale_created();

DROP TRIGGER IF EXISTS trg_log_sale_state_change ON sales.sales;
CREATE TRIGGER trg_log_sale_state_change
  AFTER UPDATE OF state ON sales.sales
  FOR EACH ROW EXECUTE FUNCTION sales.log_sale_state_change();

DROP TRIGGER IF EXISTS trg_sale_events_append_only ON sales.sale_events;
CREATE TRIGGER trg_sale_events_append_only
  BEFORE UPDATE OR DELETE ON sales.sale_events
  FOR EACH ROW EXECUTE FUNCTION public.prevent_update_delete();
    `);
  }
}
