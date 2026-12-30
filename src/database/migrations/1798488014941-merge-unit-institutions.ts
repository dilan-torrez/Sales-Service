import { MigrationInterface, QueryRunner } from 'typeorm';

export class MergeUnitInstitutions1798488014941 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE sales.unit_institutions
        ADD COLUMN shortname varchar(30);

      UPDATE sales.unit_institutions
      SET name = 'UNIDAD DE PRÉSTAMOS', shortname = 'U-PRE'
      WHERE id = 1;

      UPDATE sales.unit_institutions
      SET name = 'UNIDAD DE COMPLEMENTO ECONÓMICO', shortname = 'U-CE'
      WHERE id = 2;

      UPDATE sales.unit_institutions
      SET name = 'UNIDAD DE FONDO DE RETIRO POLICIAL SOLIDARIO, CUOTA Y AUXILIO MORTUORIO',
          shortname = 'U-FRCAM'
      WHERE id = 3;

      UPDATE sales.products
      SET unit_institution_id = 3
      WHERE unit_institution_id IN (4, 5);

      UPDATE sales.sales
      SET unit_institution_id = 3
      WHERE unit_institution_id IN (4, 5);

      UPDATE sales.product_correlatives
      SET unit_institution_id = 3
      WHERE unit_institution_id IN (4, 5);

      DELETE FROM sales.unit_institutions
      WHERE id IN (4, 5);

      UPDATE sales.unit_institutions
      SET shortname = 'U-' || id
      WHERE shortname IS NULL;

      ALTER TABLE sales.unit_institutions
        ALTER COLUMN shortname SET NOT NULL;

      CREATE UNIQUE INDEX uq_unit_institutions_shortname
        ON sales.unit_institutions (shortname)
        WHERE deleted_at IS NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS sales.uq_unit_institutions_shortname;

      INSERT INTO sales.unit_institutions
        (id, name, shortname, financial_entity_id, account_id, currency_type_id)
      SELECT 4, 'UNIDAD DE CUOTA MORTUORIA', 'U-CM',
             financial_entity_id, account_id, currency_type_id
      FROM sales.unit_institutions WHERE id = 3
      ON CONFLICT DO NOTHING;

      INSERT INTO sales.unit_institutions
        (id, name, shortname, financial_entity_id, account_id, currency_type_id)
      SELECT 5, 'UNIDAD DE AUXILIO MORTUORIO', 'U-AM',
             financial_entity_id, account_id, currency_type_id
      FROM sales.unit_institutions WHERE id = 3
      ON CONFLICT DO NOTHING;

      SELECT setval(
        pg_get_serial_sequence('sales.unit_institutions', 'id'),
        GREATEST((SELECT COALESCE(MAX(id), 1) FROM sales.unit_institutions), 1),
        true
      );

      UPDATE sales.products
      SET unit_institution_id = CASE code
        WHEN 'F-CM' THEN 4
        WHEN 'F-AM' THEN 5
        ELSE unit_institution_id
      END
      WHERE code IN ('F-CM', 'F-AM');

      UPDATE sales.sales s
      SET unit_institution_id = CASE p.code
        WHEN 'F-CM' THEN 4
        WHEN 'F-AM' THEN 5
        ELSE s.unit_institution_id
      END
      FROM sales.products p
      WHERE s.product_id = p.id AND p.code IN ('F-CM', 'F-AM');

      UPDATE sales.product_correlatives pc
      SET unit_institution_id = CASE p.code
        WHEN 'F-CM' THEN 4
        WHEN 'F-AM' THEN 5
        ELSE pc.unit_institution_id
      END
      FROM sales.products p
      WHERE pc.product_id = p.id AND p.code IN ('F-CM', 'F-AM');

      UPDATE sales.unit_institutions
      SET name = 'UNIDAD DE FONDO DE RETIRO'
      WHERE id = 3;

      ALTER TABLE sales.unit_institutions
        DROP COLUMN IF EXISTS shortname;
    `);
  }
}
