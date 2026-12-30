import { DataSource } from 'typeorm';
import { Seeder } from 'typeorm-extension';

/**
 * Por el momento todas las unidades usan la misma cuenta de Servicios Varios.
 * Cuando cambie el criterio, reemplazar ACCOUNT_NAME por el mapeo por unidad.
 */
const ACCOUNT_NAME = 'SERVICIOS VARIOS';
const CURRENCY_SHORTNAME = 'BOB';

const UNIT_NAMES = [
  ['UNIDAD DE PRÉSTAMOS', 'U-PRE'],
  ['UNIDAD DE COMPLEMENTO ECONÓMICO', 'U-CE'],
  [
    'UNIDAD DE FONDO DE RETIRO POLICIAL SOLIDARIO, CUOTA Y AUXILIO MORTUORIO',
    'U-FRCAM',
  ],
];

export class UnitInstitutions1797511663382 implements Seeder {
  track = true;

  public async run(dataSource: DataSource): Promise<void> {
    const accounts: Array<{
      account_id: number;
      financial_entity_id: number;
      currency_type_id: number;
    }> = await dataSource.query(
      `
        SELECT
          a.id AS account_id,
          a.financial_entity_id,
          c.id AS currency_type_id
        FROM global.accounts a
        CROSS JOIN sales.currency_types c
        WHERE a.name = $1
          AND a.deleted_at IS NULL
          AND c.shortname = $2
        LIMIT 1
      `,
      [ACCOUNT_NAME, CURRENCY_SHORTNAME],
    );

    if (accounts.length === 0) {
      console.warn(
        `No se crearon unidades: no existe la cuenta ${ACCOUNT_NAME} en moneda ${CURRENCY_SHORTNAME}`,
      );
      return;
    }

    const { account_id, financial_entity_id, currency_type_id } = accounts[0];

    for (const [name, shortname] of UNIT_NAMES) {
      await dataSource.query(
        `
          INSERT INTO sales.unit_institutions
            (name, shortname, financial_entity_id, account_id, currency_type_id)
          VALUES ($1, $2, $3, $4, $5)
          ON CONFLICT DO NOTHING
        `,
        [name, shortname, financial_entity_id, account_id, currency_type_id],
      );
    }
  }
}
