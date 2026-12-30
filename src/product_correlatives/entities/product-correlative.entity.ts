import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity({ schema: 'sales', name: 'product_correlatives' })
export class ProductCorrelative {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: number;

  @Column({ name: 'sale_id', type: 'bigint' })
  saleId: number;

  @Column({ name: 'product_id', type: 'int' })
  productId: number;

  @Column({ name: 'product_code', type: 'varchar', length: 20 })
  productCode: string;

  @Column({ name: 'unit_institution_id', type: 'int' })
  unitInstitutionId: number;

  @Column({ name: 'correlative_number', type: 'bigint' })
  correlativeNumber: number;
}
