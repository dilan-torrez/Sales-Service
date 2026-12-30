import { DataSource } from 'typeorm';
import { Seeder } from 'typeorm-extension';

export class Products1797511662587 implements Seeder {
  track = true;

  public async run(dataSource: DataSource): Promise<void> {
    await dataSource.query(`
      INSERT INTO sales.products (id, name, code, price, unit_institution_id, is_valid)
      VALUES
        (1, 'Folder de Complemento Económico', 'F-CE', 25.00, 2, true),
        (2, 'Folder de Fondo de Retiro', 'F-FR', 25.00, 3, true),
        (3, 'Folder de Cuota Mortuoria', 'F-CM', 25.00, 3, true),
        (4, 'Folder de Auxilio Mortuorio', 'F-AM', 25.00, 3, true),
        (5, 'Gastos Administrativos Sector Activo', 'GA-PA', 25.00, 1, true),
        (6, 'Gastos Administrativos Sector Pasivo', 'GA-PP', 15.00, 1, true)
      ON CONFLICT DO NOTHING
    `);

    await dataSource.query(`
      SELECT setval(
        pg_get_serial_sequence('sales.products', 'id'),
        GREATEST((SELECT COALESCE(MAX(id), 1) FROM sales.products), 1),
        true
      )
    `);
  }
}
