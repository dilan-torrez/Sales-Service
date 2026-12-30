import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { QrAuditLog } from './entities/qr-audit-log.entity';
import { ServiceResponse } from '../common/interfaces/service-response.interface';
import { FindQrAuditLogsDto } from './dto';

export interface QrAuditInput {
  saleId?: number | null;
  qrPaymentId?: number | null;
  qrId?: string | null;
  eventType: string;
  source: string;
  outcome?: 'INFO' | 'WARN' | 'ERROR';
  correlationId?: string | null;
  message?: string | null;
  requestPayload?: unknown;
  responsePayload?: unknown;
  errorCode?: string | null;
  errorMessage?: string | null;
}

@Injectable()
export class QrAuditLogsService {
  private readonly logger = new Logger(QrAuditLogsService.name);

  constructor(
    @InjectRepository(QrAuditLog)
    private readonly auditRepository: Repository<QrAuditLog>,
  ) {}

  async log(input: QrAuditInput, manager?: EntityManager): Promise<void> {
    const repository = manager
      ? manager.getRepository(QrAuditLog)
      : this.auditRepository;

    await repository.save(
      repository.create({
        saleId: input.saleId ?? null,
        qrPaymentId: input.qrPaymentId ?? null,
        qrId: input.qrId ?? null,
        eventType: input.eventType,
        source: input.source,
        outcome: input.outcome ?? 'INFO',
        correlationId: input.correlationId ?? null,
        message: input.message ?? null,
        requestPayload: input.requestPayload ?? null,
        responsePayload: input.responsePayload ?? null,
        errorCode: input.errorCode ?? null,
        errorMessage: input.errorMessage ?? null,
      }),
    );

    const logLine = JSON.stringify({
      eventType: input.eventType,
      source: input.source,
      outcome: input.outcome ?? 'INFO',
      saleId: input.saleId ?? null,
      qrPaymentId: input.qrPaymentId ?? null,
      qrId: input.qrId ?? null,
      correlationId: input.correlationId ?? null,
      errorCode: input.errorCode ?? null,
      message: input.message ?? null,
    });

    if (input.outcome === 'ERROR') {
      this.logger.error(logLine);
    } else if (input.outcome === 'WARN') {
      this.logger.warn(logLine);
    } else {
      this.logger.log(logLine);
    }
  }

  async findAll(filters: FindQrAuditLogsDto): Promise<ServiceResponse<QrAuditLog[]>> {
    try {
      const query = this.auditRepository.createQueryBuilder('audit');

      if (filters.saleId !== undefined) {
        query.andWhere('audit.sale_id = :saleId', { saleId: filters.saleId });
      }
      if (filters.qrId) {
        query.andWhere('audit.qr_id = :qrId', { qrId: filters.qrId });
      }
      if (filters.eventType) {
        query.andWhere('audit.event_type = :eventType', {
          eventType: filters.eventType,
        });
      }

      const logs = await query
        .orderBy('audit.id', 'DESC')
        .take(filters.limit ?? 200)
        .getMany();

      return {
        error: false,
        message: 'Auditoría QR obtenida correctamente',
        data: logs,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`No se pudo obtener la auditoría QR: ${message}`);
      return { error: true, message, data: null };
    }
  }
}
