import { MigrationInterface, QueryRunner } from 'typeorm';

export class BankReceiptNumber1798489498924 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE sales.sales
        ADD COLUMN bank_receipt_number varchar(50);

      CREATE OR REPLACE FUNCTION sales.validate_payment_account()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $function$
      DECLARE
        method_shortname varchar(30);
      BEGIN
        SELECT shortname INTO method_shortname
        FROM sales.payment_types
        WHERE id = NEW.payment_type_id;

        IF method_shortname = 'BANK_DEPOSIT'
           AND (NEW.bank_receipt_number IS NULL OR btrim(NEW.bank_receipt_number) = '') THEN
          RAISE EXCEPTION
            'bank_receipt_number es obligatorio para el tipo de pago %', method_shortname;
        END IF;

        RETURN NEW;
      END;
      $function$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION sales.validate_payment_account()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $function$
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
      $function$;

      ALTER TABLE sales.sales
        DROP COLUMN IF EXISTS bank_receipt_number;
    `);
  }
}
