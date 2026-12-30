import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity({ schema: 'sales', name: 'qr_audit_logs' })
export class QrAuditLog {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: number;

  @Column({ name: 'sale_id', type: 'bigint', nullable: true })
  saleId?: number | null;

  @Column({ name: 'qr_payment_id', type: 'bigint', nullable: true })
  qrPaymentId?: number | null;

  @Column({ name: 'qr_id', type: 'varchar', length: 80, nullable: true })
  qrId?: string | null;

  @Column({ name: 'event_type', type: 'varchar', length: 80 })
  eventType: string;

  @Column({ type: 'varchar', length: 40 })
  source: string;

  @Column({ type: 'varchar', length: 20, default: 'INFO' })
  outcome: string;

  @Column({ name: 'correlation_id', type: 'varchar', length: 100, nullable: true })
  correlationId?: string | null;

  @Column({ type: 'text', nullable: true })
  message?: string | null;

  @Column({ name: 'request_payload', type: 'jsonb', nullable: true })
  requestPayload?: unknown;

  @Column({ name: 'response_payload', type: 'jsonb', nullable: true })
  responsePayload?: unknown;

  @Column({ name: 'error_code', type: 'varchar', length: 80, nullable: true })
  errorCode?: string | null;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage?: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
