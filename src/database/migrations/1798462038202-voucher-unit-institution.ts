import { MigrationInterface, QueryRunner } from 'typeorm';

export class VoucherUnitInstitution1798462038202 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE sales.vouchers
        ADD COLUMN unit_institution_id int;

      UPDATE sales.vouchers v
      SET unit_institution_id = s.unit_institution_id
      FROM sales.voucher_correlatives vc
      INNER JOIN sales.sales s ON s.id = vc.sale_id
      WHERE v.voucher_correlative_id = vc.id;

      ALTER TABLE sales.vouchers
        ALTER COLUMN unit_institution_id SET NOT NULL;

      ALTER TABLE sales.vouchers
        ADD CONSTRAINT fk_vouchers_unit_institution
        FOREIGN KEY (unit_institution_id)
        REFERENCES sales.unit_institutions(id)
        ON DELETE RESTRICT;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE sales.vouchers
        DROP CONSTRAINT IF EXISTS fk_vouchers_unit_institution;
      ALTER TABLE sales.vouchers
        DROP COLUMN IF EXISTS unit_institution_id;
    `);
  }
}
