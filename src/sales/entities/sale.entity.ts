import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { SaleState } from '../enums/sale-state.enum';

@Entity({ schema: 'sales', name: 'sales' })
export class Sale {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: number;

  @Column({ name: 'product_id', type: 'int' })
  productId: number;

  @Column({ name: 'currency_type_id', type: 'int' })
  currencyTypeId: number;

  @Column({ name: 'payment_type_id', type: 'int' })
  paymentTypeId: number;

  @Column({ name: 'unit_institution_id', type: 'int' })
  unitInstitutionId: number;

  @Column({ name: 'financial_entity_id', type: 'int' })
  financialEntityId: number;

  @Column({ name: 'person_nup', type: 'varchar', length: 30 })
  personNup: string;

  @Column({ name: 'person_id', type: 'int' })
  personId: number;

  @Column({ name: 'person_uuid', type: 'uuid' })
  personUuid: string;

  @Column({ name: 'person_full_name', type: 'varchar', length: 255 })
  personFullName: string;

  @Column({ name: 'person_phone', type: 'varchar', length: 30, nullable: true })
  personPhone?: string | null;

  @Column({ name: 'person_identity_card', type: 'varchar', length: 20 })
  personIdentityCard: string;

  @Column({
    name: 'person_account_number',
    type: 'varchar',
    length: 50,
    nullable: true,
  })
  personAccountNumber?: string | null;

  @Column({ name: 'account_number', type: 'varchar', length: 50, nullable: true })
  accountNumber?: string | null;

  @Column({
    name: 'bank_receipt_number',
    type: 'varchar',
    length: 50,
    nullable: true,
  })
  bankReceiptNumber?: string | null;

  @Column({ name: 'client_name', type: 'varchar', length: 255 })
  clientName: string;

  @Column({
    name: 'client_identity_card',
    type: 'varchar',
    length: 20,
    nullable: true,
  })
  clientIdentityCard?: string | null;

  @Column({
    name: 'gestion',
    type: 'char',
    length: 4,
    insert: false,
    update: false,
  })
  gestion: string;

  @Column({
    name: 'code',
    type: 'varchar',
    length: 30,
    insert: false,
    update: false,
  })
  code: string;

  @Column({
    type: 'enum',
    enum: SaleState,
    enumName: 'sale_state',
    default: SaleState.PENDIENTE,
  })
  state: SaleState;

  @Column({ name: 'path_file', type: 'text', nullable: true })
  pathFile?: string | null;

  @Column({ name: 'created_by', type: 'varchar', length: 100, default: 'system' })
  createdBy: string;

  @Column({ name: 'updated_by', type: 'varchar', length: 100, nullable: true })
  updatedBy?: string | null;

  @Column({ name: 'deleted_by', type: 'varchar', length: 100, nullable: true })
  deletedBy?: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    nullable: true,
  })
  deletedAt?: Date;
}
