import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity({ schema: 'sales', name: 'voucher_correlatives' })
export class VoucherCorrelative {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: number;

  @Column({ name: 'sale_id', type: 'bigint' })
  saleId: number;

  @Column({ name: 'gestion', type: 'char', length: 4 })
  gestion: string;

  @Column({ name: 'correlative_number', type: 'bigint' })
  correlativeNumber: number;
}
