import { DataSource } from 'typeorm';
import { Seeder } from 'typeorm-extension';

export class PaymentTypes1797511661722 implements Seeder {
  track = true;

  public async run(dataSource: DataSource): Promise<void> {
    await dataSource.query(`
      INSERT INTO sales.payment_types (name, shortname)
      VALUES
        ('Efectivo', 'CASH'),
        ('Código QR', 'QR'),
        ('Depósito bancario', 'BANK_DEPOSIT')
      ON CONFLICT (shortname) DO NOTHING
    `);
  }
}
