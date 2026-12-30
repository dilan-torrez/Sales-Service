import { DataSource } from 'typeorm';
import { Seeder } from 'typeorm-extension';

export class CurrencyTypes1797511657033 implements Seeder {
  track = true;

  public async run(dataSource: DataSource): Promise<void> {
    await dataSource.query(`
      INSERT INTO sales.currency_types (name, shortname, symbol, is_active)
      VALUES
        ('Bolivianos', 'BOB', 'Bs', true),
        ('Dólares', 'USD', 'USD', false)
      ON CONFLICT (shortname) DO NOTHING
    `);
  }
}
