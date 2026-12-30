import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { decimalTransformer } from '../../common/transformers/decimal.transformer';

@Entity({ schema: 'sales', name: 'vouchers' })
export class Voucher {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: number;

  @Column({ name: 'voucher_correlative_id', type: 'bigint' })
  voucherCorrelativeId: number;

  @Column({
    name: 'uuid',
    type: 'uuid',
    insert: false,
    update: false,
  })
  uuid: string;

  @Column({
    name: 'code',
    type: 'varchar',
    length: 30,
    insert: false,
    update: false,
  })
  code: string;

  @Column({
    type: 'decimal',
    precision: 12,
    scale: 2,
    transformer: decimalTransformer,
    insert: false,
    update: false,
  })
  amount: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
