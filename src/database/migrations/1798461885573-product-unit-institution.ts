import { MigrationInterface, QueryRunner } from 'typeorm';

export class ProductUnitInstitution1798461885573 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE sales.products
        ADD COLUMN unit_institution_id int;

      UPDATE sales.products p
      SET unit_institution_id = ui.id
      FROM sales.unit_institutions ui
      WHERE p.unit_institution_id IS NULL
        AND (
          (p.code = 'F-CE' AND ui.name = 'UNIDAD DE COMPLEMENTO ECONÓMICO')
          OR (p.code = 'F-FR' AND ui.name = 'UNIDAD DE FONDO DE RETIRO')
          OR (p.code = 'F-CM' AND ui.name = 'UNIDAD DE CUOTA MORTUORIA')
          OR (p.code = 'F-AM' AND ui.name = 'UNIDAD DE AUXILIO MORTUORIO')
          OR (p.code IN ('GA-PA', 'GA-PP') AND ui.name = 'UNIDAD DE PRÉSTAMOS')
        );

      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM sales.products WHERE unit_institution_id IS NULL
        ) THEN
          RAISE EXCEPTION
            'Todos los productos deben tener una unidad institucional asignada';
        END IF;
      END $$;

      ALTER TABLE sales.products
        ALTER COLUMN unit_institution_id SET NOT NULL;

      ALTER TABLE sales.products
        ADD CONSTRAINT fk_products_unit_institution
        FOREIGN KEY (unit_institution_id)
        REFERENCES sales.unit_institutions(id)
        ON DELETE RESTRICT;

      DELETE FROM sales.payment_types pt
      WHERE pt.shortname = 'BANK_TRANSFER'
        AND NOT EXISTS (
          SELECT 1 FROM sales.sales s WHERE s.payment_type_id = pt.id
        );

      UPDATE sales.payment_types
      SET is_active = false
      WHERE shortname = 'BANK_TRANSFER';
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE sales.products
        DROP CONSTRAINT IF EXISTS fk_products_unit_institution;
      ALTER TABLE sales.products
        DROP COLUMN IF EXISTS unit_institution_id;

      INSERT INTO sales.payment_types (id, name, shortname, is_active)
      VALUES (4, 'Transferencia bancaria', 'BANK_TRANSFER', true)
      ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        shortname = EXCLUDED.shortname,
        is_active = true;
    `);
  }
}
