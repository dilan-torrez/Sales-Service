import { MigrationInterface, QueryRunner } from 'typeorm';

export class QrPaymentsAudit1798462545697 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TYPE sales.qr_payment_status AS ENUM (
        'PENDIENTE',
        'PAGADO',
        'RECHAZADO',
        'EXPIRADO',
        'ERROR'
      );

      CREATE TABLE sales.qr_payments (
        id bigserial PRIMARY KEY,
        sale_id bigint NOT NULL,
        qr_id varchar(80),
        qr_status sales.qr_payment_status NOT NULL DEFAULT 'PENDIENTE',
        amount numeric(12,2) NOT NULL,
        currency_code varchar(3) NOT NULL DEFAULT 'BOB',
        account_id int,
        destination_account varchar(150),
        account_number varchar(50),
        destination_cta varchar(50),
        holder_name varchar(150),
        holder_document varchar(30),
        eif varchar(30),
        qr_image text,
        expires_at timestamptz NOT NULL,
        paid_at timestamptz,
        expired_at timestamptz,
        last_checked_at timestamptz,
        paid_order_id varchar(80),
        generation_attempts int NOT NULL DEFAULT 0,
        last_error_code varchar(80),
        last_error_message text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT fk_qr_payments_sale
          FOREIGN KEY (sale_id) REFERENCES sales.sales(id) ON DELETE RESTRICT,
        CONSTRAINT uq_qr_payments_sale UNIQUE (sale_id),
        CONSTRAINT uq_qr_payments_qr_id UNIQUE (qr_id)
      );

      CREATE INDEX idx_qr_payments_status_expires_at
        ON sales.qr_payments (qr_status, expires_at);

      CREATE UNIQUE INDEX uq_qr_payments_paid_order
        ON sales.qr_payments (paid_order_id)
        WHERE paid_order_id IS NOT NULL;

      CREATE TABLE sales.qr_audit_logs (
        id bigserial PRIMARY KEY,
        sale_id bigint,
        qr_payment_id bigint,
        qr_id varchar(80),
        event_type varchar(80) NOT NULL,
        source varchar(40) NOT NULL,
        outcome varchar(20) NOT NULL DEFAULT 'INFO',
        correlation_id varchar(100),
        message text,
        request_payload jsonb,
        response_payload jsonb,
        error_code varchar(80),
        error_message text,
        created_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE INDEX idx_qr_audit_logs_sale_id
        ON sales.qr_audit_logs (sale_id, created_at DESC);
      CREATE INDEX idx_qr_audit_logs_qr_id
        ON sales.qr_audit_logs (qr_id, created_at DESC);
      CREATE INDEX idx_qr_audit_logs_event_type
        ON sales.qr_audit_logs (event_type, created_at DESC);

      CREATE OR REPLACE FUNCTION sales.prevent_qr_audit_mutation()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        RAISE EXCEPTION 'Los registros de auditoría QR son de solo inserción';
      END;
      $$;

      CREATE TRIGGER trg_qr_audit_logs_append_only
        BEFORE UPDATE OR DELETE ON sales.qr_audit_logs
        FOR EACH ROW EXECUTE FUNCTION sales.prevent_qr_audit_mutation();
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TRIGGER IF EXISTS trg_qr_audit_logs_append_only
        ON sales.qr_audit_logs;
      DROP FUNCTION IF EXISTS sales.prevent_qr_audit_mutation();
      DROP TABLE IF EXISTS sales.qr_audit_logs;
      DROP TABLE IF EXISTS sales.qr_payments;
      DROP TYPE IF EXISTS sales.qr_payment_status;
    `);
  }
}
