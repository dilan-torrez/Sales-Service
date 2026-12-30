import { MigrationInterface, QueryRunner } from 'typeorm';

export class SaleDetailAffiliatePayer1798468237981 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP VIEW IF EXISTS sales.v_sales_with_correlatives;

      CREATE VIEW sales.v_sales_with_correlatives AS
      SELECT
        s.id AS sale_id,
        s.code AS sale_code,
        s.state,
        s.gestion,
        s.person_id,
        s.person_nup,
        s.person_full_name,
        s.person_identity_card,
        s.client_name,
        s.client_identity_card,
        s.payment_type_id,
        pt.name AS payment_type_name,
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
      LEFT JOIN sales.payment_types pt ON pt.id = s.payment_type_id
      LEFT JOIN sales.product_correlatives pc ON pc.sale_id = s.id
      LEFT JOIN sales.voucher_correlatives vc ON vc.sale_id = s.id
      LEFT JOIN sales.vouchers v ON v.voucher_correlative_id = vc.id
      WHERE s.deleted_at IS NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP VIEW IF EXISTS sales.v_sales_with_correlatives;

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
}
