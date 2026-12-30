import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { decimalTransformer } from '../../common/transformers/decimal.transformer';
import { QrPaymentStatus } from '../enums/qr-payment-status.enum';

@Entity({ schema: 'sales', name: 'qr_payments' })
export class QrPayment {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: number;

  @Column({ name: 'sale_id', type: 'bigint', unique: true })
  saleId: number;

  @Column({ name: 'qr_id', type: 'varchar', length: 80, nullable: true, unique: true })
  qrId?: string | null;

  @Column({
    name: 'qr_status',
    type: 'enum',
    enum: QrPaymentStatus,
    enumName: 'qr_payment_status',
    default: QrPaymentStatus.PENDIENTE,
  })
  qrStatus: QrPaymentStatus;

  @Column({
    type: 'decimal',
    precision: 12,
    scale: 2,
    transformer: decimalTransformer,
  })
  amount: number;

  @Column({ name: 'currency_code', type: 'varchar', length: 3, default: 'BOB' })
  currencyCode: string;

  @Column({ name: 'account_id', type: 'int', nullable: true })
  accountId?: number | null;

  @Column({ name: 'destination_account', type: 'varchar', length: 150, nullable: true })
  destinationAccount?: string | null;

  @Column({ name: 'account_number', type: 'varchar', length: 50, nullable: true })
  accountNumber?: string | null;

  @Column({ name: 'destination_cta', type: 'varchar', length: 50, nullable: true })
  destinationCta?: string | null;

  @Column({ name: 'holder_name', type: 'varchar', length: 150, nullable: true })
  holderName?: string | null;

  @Column({ name: 'holder_document', type: 'varchar', length: 30, nullable: true })
  holderDocument?: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  eif?: string | null;

  @Column({ name: 'qr_image', type: 'text', nullable: true })
  qrImage?: string | null;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt?: Date | null;

  @Column({ name: 'expired_at', type: 'timestamptz', nullable: true })
  expiredAt?: Date | null;

  @Column({ name: 'last_checked_at', type: 'timestamptz', nullable: true })
  lastCheckedAt?: Date | null;

  @Column({ name: 'paid_order_id', type: 'varchar', length: 80, nullable: true, unique: true })
  paidOrderId?: string | null;

  @Column({ name: 'generation_attempts', type: 'int', default: 0 })
  generationAttempts: number;

  @Column({ name: 'last_error_code', type: 'varchar', length: 80, nullable: true })
  lastErrorCode?: string | null;

  @Column({ name: 'last_error_message', type: 'text', nullable: true })
  lastErrorMessage?: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
