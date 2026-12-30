import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateSalesSchema1797511900872 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
CREATE SCHEMA IF NOT EXISTS sales;

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_update_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION
    'La tabla %.% es append-only; no se permite %',
    TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP;
END;
$$;

-- ---------------------------------------------------------------------------
-- Catálogos
-- ---------------------------------------------------------------------------
CREATE TABLE sales.currency_types (
  id          serial PRIMARY KEY,
  name        varchar(50) NOT NULL,
  shortname   varchar(10) NOT NULL,   -- BOB, USD...
  symbol      varchar(10),            -- Bs, USD...
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_currency_types_shortname CHECK (shortname ~ '^[A-Z]{3}$')
);
CREATE UNIQUE INDEX uq_currency_types_shortname
  ON sales.currency_types (shortname);

CREATE TABLE sales.payment_types (
  id          serial PRIMARY KEY,
  name        varchar(100) NOT NULL,
  shortname   varchar(30) NOT NULL,   -- CASH, QR, BANK_DEPOSIT, BANK_TRANSFER
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_payment_types_shortname
  ON sales.payment_types (shortname);

CREATE TABLE sales.products (
  id     serial PRIMARY KEY,
  name   varchar(150) NOT NULL,
  code   varchar(20) NOT NULL,
  price  numeric(12,2) NOT NULL,
  CONSTRAINT chk_products_price CHECK (price > 0)
);
CREATE UNIQUE INDEX uq_products_code ON sales.products (code);

-- Unidad institucional: cada unidad tiene su cuenta destino y moneda.
-- financial_entity_id/account_id son referencias lógicas a global; no FK.
CREATE TABLE sales.unit_institutions (
  id                  serial PRIMARY KEY,
  name                varchar(150) NOT NULL,
  financial_entity_id int NOT NULL,
  account_id          int NOT NULL,
  currency_type_id    int NOT NULL REFERENCES sales.currency_types(id) ON DELETE RESTRICT,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  deleted_at          timestamptz
);
CREATE UNIQUE INDEX uq_unit_institutions_name_currency
  ON sales.unit_institutions (name, currency_type_id)
  WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- Ventas
-- ---------------------------------------------------------------------------
CREATE TYPE sales.sale_state AS ENUM ('PENDIENTE', 'PAGADO', 'EXPIRADO');

CREATE TABLE sales.sales_code_sequences (
  gestion      char(4) PRIMARY KEY,
  last_number  bigint NOT NULL DEFAULT 0,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_sales_code_sequences_gestion CHECK (gestion ~ '^[0-9]{4}$'),
  CONSTRAINT chk_sales_code_sequences_last CHECK (last_number >= 0)
);

CREATE TABLE sales.sales (
  id                       bigserial PRIMARY KEY,
  product_id               int NOT NULL REFERENCES sales.products(id) ON DELETE RESTRICT,
  price                    numeric(12,2) NOT NULL,
  currency_type_id         int NOT NULL REFERENCES sales.currency_types(id) ON DELETE RESTRICT,
  payment_type_id          int NOT NULL REFERENCES sales.payment_types(id) ON DELETE RESTRICT,
  unit_institution_id      int NOT NULL REFERENCES sales.unit_institutions(id) ON DELETE RESTRICT,
  financial_entity_id      int NOT NULL,   -- referencia lógica a global.financial_entities
  affiliate_id             int NOT NULL,
  person_id                int NOT NULL,
  person_uuid              uuid NOT NULL,
  affiliate_name           varchar(255) NOT NULL,
  affiliate_phone          varchar(30),
  affiliate_identity_card  varchar(20) NOT NULL,
  affiliate_account_number varchar(50),
  account_number           varchar(50),   -- cuenta del pagador; requerida para depósito/transferencia
  client_name              varchar(255) NOT NULL,
  client_identity_card     varchar(20),
  gestion                  char(4) NOT NULL DEFAULT to_char(current_date, 'YYYY'),
  code                     varchar(30) NOT NULL,
  state                    sales.sale_state NOT NULL DEFAULT 'PENDIENTE',
  path_file                text,
  created_by               varchar(100) NOT NULL DEFAULT 'system',
  updated_by               varchar(100),
  deleted_by               varchar(100),
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  deleted_at               timestamptz,
  CONSTRAINT chk_sales_price CHECK (price > 0),
  CONSTRAINT chk_sales_gestion CHECK (gestion ~ '^[0-9]{4}$'),
  CONSTRAINT chk_sales_code CHECK (code ~ '^VF-[0-9]{8}-[0-9]{4}$')
);
CREATE UNIQUE INDEX uq_sales_code ON sales.sales (code);
CREATE INDEX idx_sales_product ON sales.sales (product_id);
CREATE INDEX idx_sales_affiliate ON sales.sales (affiliate_id);
CREATE INDEX idx_sales_person ON sales.sales (person_id);
CREATE INDEX idx_sales_state ON sales.sales (state);
CREATE INDEX idx_sales_gestion ON sales.sales (gestion);
CREATE INDEX idx_sales_created ON sales.sales (created_at DESC);

-- ---------------------------------------------------------------------------
-- Voucher: un registro por venta pagada. Sin FK de Collections hacia esta tabla.
-- ---------------------------------------------------------------------------
CREATE TABLE sales.vouchers (
  id          bigserial PRIMARY KEY,
  sale_id     bigint NOT NULL REFERENCES sales.sales(id) ON DELETE RESTRICT,
  code        varchar(30) NOT NULL,
  amount      numeric(12,2) NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_vouchers_amount CHECK (amount > 0),
  CONSTRAINT chk_vouchers_code CHECK (code ~ '^VF-[0-9]{8}-[0-9]{4}$')
);
CREATE UNIQUE INDEX uq_vouchers_sale ON sales.vouchers (sale_id);
CREATE UNIQUE INDEX uq_vouchers_code ON sales.vouchers (code);

-- ---------------------------------------------------------------------------
-- Auditoría de estado
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- Funciones y triggers de negocio
-- ---------------------------------------------------------------------------
-- Correlativo VF-00000001-YYYY por gestión, generado al crear la venta.
CREATE OR REPLACE FUNCTION sales.generate_sale_code()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  next_number bigint;
BEGIN
  IF NEW.gestion IS NULL THEN
    NEW.gestion := to_char(current_date, 'YYYY');
  END IF;

  IF NEW.code IS NULL OR btrim(NEW.code) = '' THEN
    INSERT INTO sales.sales_code_sequences (gestion, last_number)
    VALUES (NEW.gestion, 0)
    ON CONFLICT (gestion) DO NOTHING;

    UPDATE sales.sales_code_sequences
    SET last_number = last_number + 1, updated_at = now()
    WHERE gestion = NEW.gestion
    RETURNING last_number INTO next_number;

    NEW.code := 'VF-' || lpad(next_number::text, 8, '0') || '-' || NEW.gestion;
  END IF;

  RETURN NEW;
END;
$$;

-- Requerir cuenta del pagador cuando el pago es depósito/transferencia.
CREATE OR REPLACE FUNCTION sales.validate_payment_account()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  method_shortname varchar(30);
BEGIN
  SELECT shortname INTO method_shortname
  FROM sales.payment_types
  WHERE id = NEW.payment_type_id;

  IF method_shortname IN ('BANK_DEPOSIT', 'BANK_TRANSFER')
     AND (NEW.account_number IS NULL OR btrim(NEW.account_number) = '') THEN
    RAISE EXCEPTION
      'account_number es obligatorio para el tipo de pago %', method_shortname;
  END IF;

  RETURN NEW;
END;
$$;

-- Registrar automáticamente el cambio de estado en sale_events.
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

-- Registrar el estado inicial al crear la venta.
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

-- El voucher hereda código y monto de la venta si no se envían.
CREATE OR REPLACE FUNCTION sales.populate_voucher_from_sale()RETURNS trigger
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

-- Triggers updated_at
DO $$
DECLARE
  t text;
BEGIN
  FOR t IN
    SELECT unnest(ARRAY[
      'sales.currency_types',
      'sales.payment_types',
      'sales.unit_institutions',
      'sales.sales',
      'sales.sales_code_sequences'
    ])
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_updated_at ON %s', t);
    EXECUTE format(
      'CREATE TRIGGER trg_updated_at BEFORE UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
      t
    );
  END LOOP;
END;
$$;

DROP TRIGGER IF EXISTS trg_generate_sale_code ON sales.sales;
CREATE TRIGGER trg_generate_sale_code
  BEFORE INSERT ON sales.sales
  FOR EACH ROW EXECUTE FUNCTION sales.generate_sale_code();

DROP TRIGGER IF EXISTS trg_validate_payment_account ON sales.sales;
CREATE TRIGGER trg_validate_payment_account
  BEFORE INSERT OR UPDATE ON sales.sales
  FOR EACH ROW EXECUTE FUNCTION sales.validate_payment_account();

DROP TRIGGER IF EXISTS trg_log_sale_created ON sales.sales;
CREATE TRIGGER trg_log_sale_created
  AFTER INSERT ON sales.sales
  FOR EACH ROW EXECUTE FUNCTION sales.log_sale_created();

DROP TRIGGER IF EXISTS trg_log_sale_state_change ON sales.sales;
CREATE TRIGGER trg_log_sale_state_change
  AFTER UPDATE OF state ON sales.sales
  FOR EACH ROW EXECUTE FUNCTION sales.log_sale_state_change();

DROP TRIGGER IF EXISTS trg_populate_voucher_from_sale ON sales.vouchers;
CREATE TRIGGER trg_populate_voucher_from_sale
  BEFORE INSERT ON sales.vouchers
  FOR EACH ROW EXECUTE FUNCTION sales.populate_voucher_from_sale();

-- Append-only: sale_events y vouchers
DROP TRIGGER IF EXISTS trg_sale_events_append_only ON sales.sale_events;
CREATE TRIGGER trg_sale_events_append_only
  BEFORE UPDATE OR DELETE ON sales.sale_events
  FOR EACH ROW EXECUTE FUNCTION public.prevent_update_delete();

DROP TRIGGER IF EXISTS trg_vouchers_append_only ON sales.vouchers;
CREATE TRIGGER trg_vouchers_append_only
  BEFORE UPDATE OR DELETE ON sales.vouchers
  FOR EACH ROW EXECUTE FUNCTION public.prevent_update_delete();
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
DROP TABLE IF EXISTS sales.sale_events CASCADE;
DROP TABLE IF EXISTS sales.vouchers CASCADE;
DROP TABLE IF EXISTS sales.sales CASCADE;
DROP TABLE IF EXISTS sales.sales_code_sequences CASCADE;
DROP TABLE IF EXISTS sales.unit_institutions CASCADE;
DROP TABLE IF EXISTS sales.products CASCADE;
DROP TABLE IF EXISTS sales.payment_types CASCADE;
DROP TABLE IF EXISTS sales.currency_types CASCADE;
DROP FUNCTION IF EXISTS sales.generate_sale_code() CASCADE;
DROP FUNCTION IF EXISTS sales.validate_payment_account() CASCADE;
DROP FUNCTION IF EXISTS sales.log_sale_created() CASCADE;
DROP FUNCTION IF EXISTS sales.log_sale_state_change() CASCADE;
DROP FUNCTION IF EXISTS sales.populate_voucher_from_sale() CASCADE;
DROP TYPE IF EXISTS sales.sale_state CASCADE;
    `);
  }
}
