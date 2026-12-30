import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { EntityManager, Repository } from 'typeorm';
import { NatsService } from '../common/nats/nats.service';
import { ServiceResponse } from '../common/interfaces/service-response.interface';
import { Product } from '../products/entities/product.entity';
import { UnitInstitution } from '../unit_institutions/entities/unit-institution.entity';
import { CurrencyType } from '../currency_types/entities/currency-type.entity';
import { PaymentType } from '../payment_types/entities/payment-type.entity';
import { Sale } from '../sales/entities/sale.entity';
import { SaleState } from '../sales/enums/sale-state.enum';
import { Voucher } from '../vouchers/entities/voucher.entity';
import { VoucherCorrelative } from '../voucher_correlatives/entities/voucher-correlative.entity';
import { QrPayment } from './entities/qr-payment.entity';
import { QrPaymentStatus } from './enums/qr-payment-status.enum';
import {
  BcbPaymentNotificationDto,
  BcbQrStatus,
  FindPendingQrDto,
  GenerateQrDto,
  GetQrStatusDto,
} from './dto';
import { QrAuditLogsService } from '../qr_audit_logs/qr_audit_logs.service';

type BcbResponse = {
  serviceStatus: boolean;
  data: any;
  message?: string | null;
  errorCode?: string | null;
  raw?: any;
};

@Injectable()
export class QrPaymentsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(QrPaymentsService.name);
  private readonly qrExpirationMinutes = this.readPositiveNumber(
    process.env.QR_EXPIRATION_MINUTES,
    15,
  );
  private readonly qrSweepIntervalMs = this.readPositiveNumber(
    process.env.QR_SWEEP_INTERVAL_MS,
    60_000,
  );
  private readonly maxGenerationAttempts = this.readPositiveNumber(
    process.env.QR_MAX_GENERATION_ATTEMPTS,
    3,
  );
  private sweepTimer: NodeJS.Timeout | null = null;
  private sweepRunning = false;

  constructor(
    @InjectRepository(QrPayment)
    private readonly qrPaymentRepository: Repository<QrPayment>,
    @InjectRepository(Sale)
    private readonly saleRepository: Repository<Sale>,
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    @InjectRepository(UnitInstitution)
    private readonly unitInstitutionRepository: Repository<UnitInstitution>,
    @InjectRepository(CurrencyType)
    private readonly currencyTypeRepository: Repository<CurrencyType>,
    @InjectRepository(PaymentType)
    private readonly paymentTypeRepository: Repository<PaymentType>,
    @InjectRepository(Voucher)
    private readonly voucherRepository: Repository<Voucher>,
    @InjectRepository(VoucherCorrelative)
    private readonly voucherCorrelativeRepository: Repository<VoucherCorrelative>,
    private readonly nats: NatsService,
    private readonly auditLogs: QrAuditLogsService,
  ) {}

  onModuleInit(): void {
    this.sweepTimer = setInterval(
      () => void this.runQrExpirationSweep(),
      this.qrSweepIntervalMs,
    );
    this.sweepTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
  }

  async generateQr(payload: GenerateQrDto): Promise<ServiceResponse<any>> {
    const saleId = Number(payload?.saleId);
    const correlationId = randomUUID();

    if (!Number.isInteger(saleId) || saleId <= 0) {
      return this.error('Debe enviar un saleId válido');
    }

    try {
      const sale = await this.saleRepository.findOneBy({ id: saleId });
      if (!sale) {
        await this.audit({
          saleId,
          eventType: 'QR_GENERATION_REJECTED',
          source: 'SALES_SERVICE',
          outcome: 'ERROR',
          correlationId,
          message: 'Venta no encontrada',
          errorCode: 'SALE_NOT_FOUND',
          errorMessage: `Venta ${saleId} no encontrada`,
        });
        return this.error(`Venta ${saleId} no encontrada`);
      }

      if (sale.state !== SaleState.PENDIENTE) {
        const message =
          sale.state === SaleState.PAGADO
            ? 'La venta ya está pagada; no se puede generar otro QR'
            : 'La venta está expirada; no se puede generar otro QR';
        await this.audit({
          saleId: sale.id,
          eventType: 'QR_GENERATION_REJECTED',
          source: 'SALES_SERVICE',
          outcome: 'ERROR',
          correlationId,
          message,
          errorCode: 'SALE_NOT_PENDING',
          errorMessage: message,
        });
        return this.error(message);
      }

      const paymentType = await this.paymentTypeRepository.findOneBy({
        id: sale.paymentTypeId,
      });
      if (!paymentType || paymentType.shortname !== 'QR') {
        const message = 'La venta no corresponde a un pago QR';
        await this.audit({
          saleId: sale.id,
          eventType: 'QR_GENERATION_REJECTED',
          source: 'SALES_SERVICE',
          outcome: 'ERROR',
          correlationId,
          message,
          errorCode: 'PAYMENT_TYPE_NOT_QR',
          errorMessage: message,
        });
        return this.error(message);
      }

      const existing = await this.qrPaymentRepository.findOneBy({ saleId });
      const now = new Date();

      if (existing?.qrStatus === QrPaymentStatus.PAGADO) {
        const message = 'El QR de esta venta ya fue pagado';
        await this.audit({
          saleId: sale.id,
          qrPaymentId: existing.id,
          qrId: existing.qrId,
          eventType: 'QR_GENERATION_REJECTED',
          source: 'SALES_SERVICE',
          outcome: 'ERROR',
          correlationId,
          message,
          errorCode: 'QR_ALREADY_PAID',
          errorMessage: message,
        });
        return this.error(message);
      }

      if (
        existing?.qrStatus === QrPaymentStatus.EXPIRADO ||
        existing?.qrStatus === QrPaymentStatus.RECHAZADO
      ) {
        const message = 'El QR de esta venta ya está cerrado';
        await this.audit({
          saleId: sale.id,
          qrPaymentId: existing.id,
          qrId: existing.qrId,
          eventType: 'QR_GENERATION_REJECTED',
          source: 'SALES_SERVICE',
          outcome: 'ERROR',
          correlationId,
          message,
          errorCode: 'QR_ALREADY_CLOSED',
          errorMessage: message,
        });
        return this.error(message);
      }

      if (existing?.qrId && existing.qrStatus === QrPaymentStatus.PENDIENTE) {
        if (existing.expiresAt.getTime() > now.getTime()) {
          await this.audit({
            saleId: sale.id,
            qrPaymentId: existing.id,
            qrId: existing.qrId,
            eventType: 'QR_GENERATION_IDEMPOTENT',
            source: 'SALES_SERVICE',
            outcome: 'INFO',
            correlationId,
            message: 'Se devolvió el QR ya generado',
          });
          return this.success('QR ya generado para la venta', {
            ...this.buildQrResult(sale, existing),
          });
        }

        const message = 'El QR de esta venta expiró; no se puede volver a generar';
        await this.audit({
          saleId: sale.id,
          qrPaymentId: existing.id,
          qrId: existing.qrId,
          eventType: 'QR_GENERATION_REJECTED',
          source: 'SALES_SERVICE',
          outcome: 'ERROR',
          correlationId,
          message,
          errorCode: 'QR_EXPIRED',
          errorMessage: message,
        });
        return this.error(message);
      }

      if (
        existing?.qrId &&
        existing.qrStatus !== QrPaymentStatus.PENDIENTE
      ) {
        const message = 'El QR ya tiene un identificador emitido; requiere revisión';
        await this.audit({
          saleId: sale.id,
          qrPaymentId: existing.id,
          qrId: existing.qrId,
          eventType: 'QR_GENERATION_REJECTED',
          source: 'SALES_SERVICE',
          outcome: 'ERROR',
          correlationId,
          message,
          errorCode: 'QR_HAS_EXISTING_ID',
          errorMessage: message,
        });
        return this.error(message);
      }

      if ((existing?.generationAttempts ?? 0) >= this.maxGenerationAttempts) {
        const message = 'Se alcanzó el máximo de intentos de generación QR';
        await this.audit({
          saleId: sale.id,
          qrPaymentId: existing?.id,
          qrId: existing?.qrId,
          eventType: 'QR_GENERATION_REJECTED',
          source: 'SALES_SERVICE',
          outcome: 'ERROR',
          correlationId,
          message,
          errorCode: 'QR_GENERATION_ATTEMPTS_EXCEEDED',
          errorMessage: message,
        });
        return this.error(message);
      }

      const product = await this.productRepository.findOneBy({
        id: sale.productId,
      });
      if (!product) {
        return this.error(`Producto ${sale.productId} no encontrado`);
      }

      const unit = await this.unitInstitutionRepository.findOneBy({
        id: sale.unitInstitutionId,
      });
      if (!unit) {
        return this.error(
          `Unidad institucional ${sale.unitInstitutionId} no encontrada`,
        );
      }

      const currency = await this.currencyTypeRepository.findOneBy({
        id: sale.currencyTypeId,
      });
      if (!currency) {
        return this.error(`Moneda ${sale.currencyTypeId} no encontrada`);
      }

      const amount = Number(product.price);
      if (!Number.isFinite(amount) || amount <= 0) {
        return this.error('El producto no tiene un precio válido para generar QR');
      }

      const expiresAt = this.buildDefaultQrExpiration();
      let qrPayment: QrPayment;

      if (existing) {
        existing.qrStatus = QrPaymentStatus.PENDIENTE;
        existing.generationAttempts += 1;
        existing.expiresAt = expiresAt;
        existing.amount = amount;
        existing.currencyCode = currency.shortname;
        existing.lastErrorCode = null;
        existing.lastErrorMessage = null;
        existing.paidOrderId = null;
        qrPayment = await this.qrPaymentRepository.save(existing);
      } else {
        qrPayment = await this.qrPaymentRepository.save(
          this.qrPaymentRepository.create({
            saleId: sale.id,
            qrStatus: QrPaymentStatus.PENDIENTE,
            amount,
            currencyCode: currency.shortname,
            expiresAt,
            generationAttempts: 1,
          }),
        );
      }

      await this.audit({
        saleId: sale.id,
        qrPaymentId: qrPayment.id,
        eventType: 'QR_GENERATION_REQUESTED',
        source: 'SALES_SERVICE',
        outcome: 'INFO',
        correlationId,
        message: 'Solicitud de generación de QR',
        requestPayload: {
          saleId: sale.id,
          saleCode: sale.code,
          personId: sale.personId,
          productId: product.id,
          productCode: product.code,
          amount,
          currency: currency.shortname,
          unitInstitutionId: unit.id,
        },
      });

      let accountData: Awaited<ReturnType<QrPaymentsService['resolveDestinationAccount']>>;
      try {
        accountData = await this.resolveDestinationAccount(unit, qrPayment, sale);
      } catch (error: any) {
        const message = this.errorMessage(error);
        qrPayment.qrStatus = QrPaymentStatus.ERROR;
        qrPayment.lastErrorCode = 'DESTINATION_ACCOUNT_ERROR';
        qrPayment.lastErrorMessage = message;
        await this.qrPaymentRepository.save(qrPayment);
        await this.audit({
          saleId: sale.id,
          qrPaymentId: qrPayment.id,
          eventType: 'QR_ACCOUNT_RESOLUTION_FAILED',
          source: 'SALES_SERVICE',
          outcome: 'ERROR',
          correlationId,
          message,
          errorCode: 'DESTINATION_ACCOUNT_ERROR',
          errorMessage: message,
        });
        return this.error(message);
      }

      qrPayment.accountId = accountData.accountId;
      qrPayment.destinationAccount = accountData.destinationAccount;
      qrPayment.accountNumber = accountData.accountNumber;
      qrPayment.destinationCta = accountData.destinationCta;
      qrPayment.holderName = accountData.holderName;
      qrPayment.holderDocument = accountData.holderDocument;
      qrPayment.eif = accountData.eif;
      qrPayment = await this.qrPaymentRepository.save(qrPayment);

      await this.audit({
        saleId: sale.id,
        qrPaymentId: qrPayment.id,
        eventType: 'QR_ACCOUNT_RESOLVED',
        source: 'SALES_SERVICE',
        outcome: 'INFO',
        correlationId,
        message: 'Cuenta destino del QR resuelta',
        responsePayload: {
          accountId: accountData.accountId,
          destinationAccount: accountData.destinationAccount,
          accountNumber: accountData.accountNumber,
          destinationCta: accountData.destinationCta,
          holderName: accountData.holderName,
          holderDocument: accountData.holderDocument,
          eif: accountData.eif,
        },
      });

      const bcbPayload = this.buildBcbQrPayload(
        sale,
        product,
        qrPayment,
        accountData,
        expiresAt,
      );

      const bcbResult = (await this.nats.firstValue(
        'bcb.generateQr',
        bcbPayload,
      )) as BcbResponse;

      if (!this.isBcbGenerationSuccess(bcbResult)) {
        const message = this.bcbErrorMessage(
          bcbResult,
          'BCB no confirmó la generación del QR',
        );
        qrPayment.qrStatus = QrPaymentStatus.ERROR;
        qrPayment.lastErrorCode = bcbResult.errorCode ?? 'BCB_GENERATION_FAILED';
        qrPayment.lastErrorMessage = message;
        await this.qrPaymentRepository.save(qrPayment);
        await this.audit({
          saleId: sale.id,
          qrPaymentId: qrPayment.id,
          eventType: 'BCB_QR_GENERATION_FAILED',
          source: 'SALES_SERVICE',
          outcome: 'ERROR',
          correlationId,
          message,
          requestPayload: bcbPayload,
          responsePayload: this.safeBcbResponse(bcbResult),
          errorCode: bcbResult.errorCode ?? 'BCB_GENERATION_FAILED',
          errorMessage: message,
        });
        return this.error(message);
      }

      const bcbData = bcbResult.data ?? bcbResult.raw;
      const generated = bcbData?.datos ?? bcbData;
      const qrId = String(generated?.idQr ?? '').trim();
      const qrImage = String(generated?.imagenQr ?? '').trim();

      if (!qrId || !qrImage) {
        const message = 'BCB respondió sin idQr o sin imagen QR';
        qrPayment.qrStatus = QrPaymentStatus.ERROR;
        qrPayment.lastErrorCode = 'BCB_INVALID_RESPONSE';
        qrPayment.lastErrorMessage = message;
        await this.qrPaymentRepository.save(qrPayment);
        await this.audit({
          saleId: sale.id,
          qrPaymentId: qrPayment.id,
          eventType: 'BCB_QR_GENERATION_FAILED',
          source: 'SALES_SERVICE',
          outcome: 'ERROR',
          correlationId,
          message,
          requestPayload: bcbPayload,
          responsePayload: this.safeBcbResponse(bcbResult),
          errorCode: 'BCB_INVALID_RESPONSE',
          errorMessage: message,
        });
        return this.error(message);
      }

      qrPayment.qrId = qrId;
      qrPayment.qrImage = qrImage;
      qrPayment.qrStatus = QrPaymentStatus.PENDIENTE;
      qrPayment.lastErrorCode = null;
      qrPayment.lastErrorMessage = null;
      qrPayment = await this.qrPaymentRepository.save(qrPayment);

      await this.audit({
        saleId: sale.id,
        qrPaymentId: qrPayment.id,
        qrId,
        eventType: 'BCB_QR_GENERATED',
        source: 'SALES_SERVICE',
        outcome: 'INFO',
        correlationId,
        message: 'QR generado en BCB',
        requestPayload: bcbPayload,
        responsePayload: {
          idQr: qrId,
          imageLength: qrImage.length,
        },
      });

      return this.success('QR generado correctamente', this.buildQrResult(sale, qrPayment));
    } catch (error: any) {
      const message = this.errorMessage(error);
      this.logger.error(`Error generando QR para venta ${saleId}: ${message}`);
      await this.audit({
        saleId,
        eventType: 'QR_GENERATION_FAILED',
        source: 'SALES_SERVICE',
        outcome: 'ERROR',
        correlationId,
        message,
        errorCode: 'QR_GENERATION_EXCEPTION',
        errorMessage: message,
      });
      return this.error(message);
    }
  }

  async getStatus(filters: GetQrStatusDto): Promise<ServiceResponse<any>> {
    const saleId = filters?.saleId ? Number(filters.saleId) : undefined;
    const qrId = filters?.qrId?.trim();

    if (!saleId && !qrId) {
      return this.error('Debe enviar saleId o qrId');
    }

    try {
      let qrPayment = qrId
        ? await this.qrPaymentRepository.findOneBy({ qrId })
        : await this.qrPaymentRepository.findOneBy({ saleId: saleId as number });

      if (!qrPayment) {
        if (!saleId) {
          return this.error('No se encontró un QR para la venta indicada');
        }

        const saleWithoutQr = await this.saleRepository.findOneBy({
          id: saleId,
        });
        if (!saleWithoutQr) {
          return this.error('No se encontró la venta indicada');
        }

        return this.success('La venta no tiene QR generado', {
          saleId: saleWithoutQr.id,
          saleCode: saleWithoutQr.code,
          saleState: saleWithoutQr.state,
          qrId: null,
          qrStatus: QrPaymentStatus.ERROR,
          qrImage: null,
          amount: null,
          currencyCode: null,
          voucher: null,
        });
      }

      const sale = await this.saleRepository.findOneBy({ id: qrPayment.saleId });
      if (!sale) {
        return this.error('No se encontró la venta asociada al QR');
      }

      if (qrPayment.qrStatus === QrPaymentStatus.PAGADO) {
        return this.success(
          'El QR ya fue pagado',
          await this.buildStatusResult(qrPayment, sale),
        );
      }

      if (
        qrPayment.qrStatus === QrPaymentStatus.EXPIRADO ||
        qrPayment.qrStatus === QrPaymentStatus.RECHAZADO
      ) {
        return this.success(
          'El QR ya está cerrado',
          await this.buildStatusResult(qrPayment, sale),
        );
      }

      if (!qrPayment.qrId) {
        return this.success(
          'El QR no tiene identificador BCB',
          await this.buildStatusResult(qrPayment, sale),
        );
      }

      const bcbResult = (await this.nats.firstValue('bcb.qrStatus', {
        qrId: qrPayment.qrId,
      })) as BcbResponse;

      if (!bcbResult.serviceStatus || !bcbResult.data?.statusValidation) {
        const message = this.bcbErrorMessage(
          bcbResult,
          'No se pudo consultar el estado del QR en BCB',
        );
        await this.audit({
          saleId: sale.id,
          qrPaymentId: qrPayment.id,
          qrId: qrPayment.qrId,
          eventType: 'BCB_QR_STATUS_FAILED',
          source: 'SALES_SERVICE',
          outcome: 'ERROR',
          message,
          responsePayload: this.safeBcbResponse(bcbResult),
          errorCode: bcbResult.errorCode ?? 'BCB_STATUS_UNAVAILABLE',
          errorMessage: message,
        });
        return this.error(message);
      }

      const validation = bcbResult.data.statusValidation;
      qrPayment.lastCheckedAt = new Date();

      if (validation.isPaid) {
        const processedOrder = this.extractProcessedQrOrder(bcbResult.data);
        if (!processedOrder) {
          const message =
            'BCB reportó el QR como pagado pero no devolvió la orden procesada';
          await this.audit({
            saleId: sale.id,
            qrPaymentId: qrPayment.id,
            qrId: qrPayment.qrId,
            eventType: 'BCB_QR_STATUS_INCONSISTENT',
            source: 'SALES_SERVICE',
            outcome: 'ERROR',
            message,
            responsePayload: this.safeBcbResponse(bcbResult),
            errorCode: 'BCB_PAID_WITHOUT_ORDER',
            errorMessage: message,
          });
          return this.error(message);
        }

        await this.audit({
          saleId: sale.id,
          qrPaymentId: qrPayment.id,
          qrId: qrPayment.qrId,
          eventType: 'BCB_QR_STATUS_PAID',
          source: 'SALES_SERVICE',
          outcome: 'INFO',
          message: 'BCB reportó el QR como pagado',
          responsePayload: this.safeBcbResponse(bcbResult),
        });

        return this.processBcbPaymentNotification(
          this.notificationFromOrder(bcbResult.data, processedOrder, qrPayment.qrId),
          'BCB_STATUS_QUERY',
        );
      }

      if (validation.isRejected) {
        return this.closeQrPayment(
          qrPayment,
          sale,
          QrPaymentStatus.RECHAZADO,
          'BCB reportó el QR como rechazado',
          'BCB_QR_REJECTED',
          'SALES_SERVICE',
        );
      }

      if (qrPayment.expiresAt.getTime() <= Date.now()) {
        return this.closeQrPayment(
          qrPayment,
          sale,
          QrPaymentStatus.EXPIRADO,
          'El QR alcanzó su fecha de expiración',
          'QR_EXPIRED',
          'SALES_SERVICE',
        );
      }

      qrPayment = await this.qrPaymentRepository.save(qrPayment);
      await this.audit({
        saleId: sale.id,
        qrPaymentId: qrPayment.id,
        qrId: qrPayment.qrId,
        eventType: 'BCB_QR_STATUS_PENDING',
        source: 'SALES_SERVICE',
        outcome: 'INFO',
        message: 'QR pendiente según BCB',
        responsePayload: {
          statusValidation: validation,
        },
      });

      return this.success(
        'Estado del QR consultado correctamente',
        await this.buildStatusResult(qrPayment, sale),
      );
    } catch (error: any) {
      const message = this.errorMessage(error);
      this.logger.error(`Error consultando estado QR: ${message}`);
      return this.error(message);
    }
  }

  async findPending(filters: FindPendingQrDto): Promise<ServiceResponse<any[]>> {
    try {
      const query = this.qrPaymentRepository
        .createQueryBuilder('qr')
        .innerJoin(Sale, 'sale', 'sale.id = qr.sale_id')
        .leftJoin(Product, 'product', 'product.id = sale.product_id')
        .leftJoin(
          UnitInstitution,
          'unit',
          'unit.id = sale.unit_institution_id',
        )
        .where('qr.qr_status = :status', { status: QrPaymentStatus.PENDIENTE })
        .andWhere('qr.expires_at > now()');

      if (filters?.personId) {
        query.andWhere('sale.person_id = :personId', {
          personId: filters.personId,
        });
      }

      const rows = await query
        .select([
          'qr.id AS qr_payment_id',
          'qr.sale_id AS sale_id',
          'qr.qr_id AS qr_id',
          'qr.qr_status AS qr_status',
          'qr.amount AS amount',
          'qr.currency_code AS currency_code',
          'qr.expires_at AS expires_at',
          'qr.qr_image AS qr_image',
          'sale.code AS sale_code',
          'sale.person_id AS person_id',
          'sale.person_full_name AS person_full_name',
          'sale.person_identity_card AS person_identity_card',
          'sale.client_name AS client_name',
          'product.code AS product_code',
          'product.name AS product_name',
          'unit.name AS unit_institution_name',
        ])
        .orderBy('qr.expires_at', 'ASC')
        .getRawMany();

      return this.success('QR pendientes obtenidos correctamente', rows);
    } catch (error: any) {
      return this.error(this.errorMessage(error));
    }
  }

  async processBcbPaymentNotification(
    notification: BcbPaymentNotificationDto,
    source = 'BCB_WEBHOOK',
  ): Promise<ServiceResponse<any>> {
    const correlationId = randomUUID();
    const qrId = String(notification?.idQR ?? '').trim();

    await this.audit({
      qrId: qrId || null,
      eventType: 'BCB_NOTIFICATION_RECEIVED',
      source,
      outcome: 'INFO',
      correlationId,
      message: 'Notificación BCB recibida',
      requestPayload: notification,
    });

    try {
      const result = await this.qrPaymentRepository.manager.transaction(
        async (manager) => {
          const qrPayment = await manager.findOne(QrPayment, {
            where: { qrId },
            lock: { mode: 'pessimistic_write' },
          });

          if (!qrPayment) {
            const message = `No se encontró un QR generado con id ${qrId || '(vacío)'}`;
            await this.audit(
              {
                qrId: qrId || null,
                eventType: 'BCB_NOTIFICATION_UNKNOWN_QR',
                source,
                outcome: 'ERROR',
                correlationId,
                message,
                requestPayload: notification,
                errorCode: 'QR_NOT_FOUND',
                errorMessage: message,
              },
              manager,
            );
            return this.error(message);
          }

          const sale = await manager.findOne(Sale, {
            where: { id: qrPayment.saleId },
            lock: { mode: 'pessimistic_write' },
          });
          if (!sale) {
            const message = `No se encontró la venta ${qrPayment.saleId}`;
            await this.audit(
              {
                saleId: qrPayment.saleId,
                qrPaymentId: qrPayment.id,
                qrId,
                eventType: 'BCB_NOTIFICATION_SALE_NOT_FOUND',
                source,
                outcome: 'ERROR',
                correlationId,
                message,
                errorCode: 'SALE_NOT_FOUND',
                errorMessage: message,
              } as any,
              manager,
            );
            return this.error(message);
          }

          await this.audit(
            {
              saleId: sale.id,
              qrPaymentId: qrPayment.id,
              qrId,
              eventType: 'BCB_NOTIFICATION_MATCHED',
              source,
              outcome: 'INFO',
              correlationId,
              message: 'Notificación asociada a venta y QR',
            },
            manager,
          );

          const metadataErrors = this.validateQrNotificationMetadata(
            qrPayment,
            sale,
            notification,
          );
          if (metadataErrors.length > 0) {
            const message = `La metadata BCB no coincide: ${metadataErrors.join('; ')}`;
            await this.audit(
              {
                saleId: sale.id,
                qrPaymentId: qrPayment.id,
                qrId,
                eventType: 'BCB_NOTIFICATION_METADATA_MISMATCH',
                source,
                outcome: 'ERROR',
                correlationId,
                message,
                requestPayload: notification,
                errorCode: 'METADATA_MISMATCH',
                errorMessage: message,
              },
              manager,
            );
            return this.error(message);
          }

          if (
            qrPayment.qrStatus === QrPaymentStatus.PAGADO &&
            sale.state === SaleState.PAGADO
          ) {
            const voucher = await this.ensureVoucher(manager, sale, qrPayment);
            await this.audit(
              {
                saleId: sale.id,
                qrPaymentId: qrPayment.id,
                qrId,
                eventType: 'BCB_NOTIFICATION_IDEMPOTENT',
                source,
                outcome: 'INFO',
                correlationId,
                message: 'La notificación ya fue procesada anteriormente',
                requestPayload: notification,
              },
              manager,
            );
            return this.success(
              'La notificación BCB ya fue procesada anteriormente',
              this.buildPaidResult(sale, qrPayment, voucher),
            );
          }

          if (
            qrPayment.qrStatus === QrPaymentStatus.EXPIRADO ||
            qrPayment.qrStatus === QrPaymentStatus.RECHAZADO ||
            sale.state === SaleState.EXPIRADO
          ) {
            const message = 'El QR está expirado o rechazado; no puede pasar a PAGADO';
            await this.audit(
              {
                saleId: sale.id,
                qrPaymentId: qrPayment.id,
                qrId,
                eventType: 'BCB_NOTIFICATION_REJECTED',
                source,
                outcome: 'WARN',
                correlationId,
                message,
                requestPayload: notification,
                errorCode: 'QR_CLOSED',
                errorMessage: message,
              },
              manager,
            );
            return this.error(message);
          }

          if (sale.state !== SaleState.PENDIENTE) {
            const message = `La venta no está pendiente; estado actual ${sale.state}`;
            await this.audit(
              {
                saleId: sale.id,
                qrPaymentId: qrPayment.id,
                qrId,
                eventType: 'BCB_NOTIFICATION_REJECTED',
                source,
                outcome: 'ERROR',
                correlationId,
                message,
                requestPayload: notification,
                errorCode: 'SALE_NOT_PENDING',
                errorMessage: message,
              },
              manager,
            );
            return this.error(message);
          }

          if (qrPayment.expiresAt.getTime() <= Date.now()) {
            qrPayment.qrStatus = QrPaymentStatus.EXPIRADO;
            qrPayment.expiredAt = new Date();
            await manager.save(qrPayment);
            sale.state = SaleState.EXPIRADO;
            await manager.save(sale);
            const message = 'El QR ya expiró; el pago no puede acreditarse';
            await this.audit(
              {
                saleId: sale.id,
                qrPaymentId: qrPayment.id,
                qrId,
                eventType: 'BCB_NOTIFICATION_AFTER_EXPIRATION',
                source,
                outcome: 'ERROR',
                correlationId,
                message,
                requestPayload: notification,
                errorCode: 'QR_EXPIRED',
                errorMessage: message,
              },
              manager,
            );
            return this.error(message);
          }

          if (notification.estado === BcbQrStatus.NO_PROCESADO) {
            qrPayment.lastCheckedAt = new Date();
            await manager.save(qrPayment);
            await this.audit(
              {
                saleId: sale.id,
                qrPaymentId: qrPayment.id,
                qrId,
                eventType: 'BCB_NOTIFICATION_PENDING',
                source,
                outcome: 'INFO',
                correlationId,
                message: 'BCB reportó el QR como no procesado',
                requestPayload: notification,
              },
              manager,
            );
            return this.success(
              'QR pendiente según BCB; no se acreditó el pago',
              await this.buildStatusResult(qrPayment, sale, manager),
            );
          }

          if (notification.estado === BcbQrStatus.RECHAZADO) {
            qrPayment.qrStatus = QrPaymentStatus.RECHAZADO;
            qrPayment.expiredAt = new Date();
            qrPayment.lastCheckedAt = new Date();
            await manager.save(qrPayment);
            sale.state = SaleState.EXPIRADO;
            await manager.save(sale);
            await this.audit(
              {
                saleId: sale.id,
                qrPaymentId: qrPayment.id,
                qrId,
                eventType: 'BCB_NOTIFICATION_REJECTED_BY_BCB',
                source,
                outcome: 'WARN',
                correlationId,
                message: 'BCB reportó el QR como rechazado',
                requestPayload: notification,
                errorCode: 'BCB_REJECTED',
              },
              manager,
            );
            return this.success(
              'QR rechazado por BCB; la venta no se acreditó',
              await this.buildStatusResult(qrPayment, sale, manager),
            );
          }

          const paymentErrors = this.validatePaidQrNotification(
            qrPayment,
            notification,
          );
          if (paymentErrors.length > 0) {
            const message = `La notificación BCB no coincide con el QR: ${paymentErrors.join('; ')}`;
            await this.audit(
              {
                saleId: sale.id,
                qrPaymentId: qrPayment.id,
                qrId,
                eventType: 'BCB_NOTIFICATION_VALIDATION_FAILED',
                source,
                outcome: 'ERROR',
                correlationId,
                message,
                requestPayload: notification,
                errorCode: 'PAYMENT_VALIDATION_FAILED',
                errorMessage: message,
              },
              manager,
            );
            return this.error(message);
          }

          qrPayment.qrStatus = QrPaymentStatus.PAGADO;
          qrPayment.paidAt = new Date();
          qrPayment.paidOrderId =
            notification.idOrdenDestinatario ?? qrPayment.paidOrderId ?? null;
          qrPayment.lastCheckedAt = new Date();
          await manager.save(qrPayment);

          sale.state = SaleState.PAGADO;
          await manager.save(sale);

          await this.audit(
            {
              saleId: sale.id,
              qrPaymentId: qrPayment.id,
              qrId,
              eventType: 'SALE_PAID_BY_BCB_QR',
              source,
              outcome: 'INFO',
              correlationId,
              message: 'Venta acreditada por notificación BCB',
              requestPayload: notification,
            },
            manager,
          );

          const voucher = await this.ensureVoucher(manager, sale, qrPayment);

          await this.audit(
            {
              saleId: sale.id,
              qrPaymentId: qrPayment.id,
              qrId,
              eventType: 'VOUCHER_ISSUED_BY_BCB_QR',
              source,
              outcome: 'INFO',
              correlationId,
              message: 'Voucher emitido automáticamente por pago QR',
              responsePayload: {
                voucherId: voucher.id,
                code: voucher.code,
                amount: voucher.amount,
                unitInstitutionId: sale.unitInstitutionId,
              },
            },
            manager,
          );

          return this.success(
            'Notificación BCB procesada; venta acreditada correctamente',
            this.buildPaidResult(sale, qrPayment, voucher),
          );
        },
      );

      return result;
    } catch (error: any) {
      const message = this.errorMessage(error);
      this.logger.error(`Error procesando notificación BCB: ${message}`);
      await this.audit({
        qrId: qrId || null,
        eventType: 'BCB_NOTIFICATION_PROCESSING_FAILED',
        source,
        outcome: 'ERROR',
        correlationId,
        message,
        requestPayload: notification,
        errorCode: 'BCB_NOTIFICATION_EXCEPTION',
        errorMessage: message,
      });
      return this.error(message);
    }
  }

  private async runQrExpirationSweep(): Promise<void> {
    if (this.sweepRunning) return;
    this.sweepRunning = true;
    try {
      await this.expirePendingQrPayments();
    } catch (error: any) {
      this.logger.error(`Error en barrido de expiración QR: ${this.errorMessage(error)}`);
    } finally {
      this.sweepRunning = false;
    }
  }

  private async expirePendingQrPayments(): Promise<void> {
    const pending = await this.qrPaymentRepository
      .createQueryBuilder('qr')
      .where('qr.qr_status IN (:...statuses)', {
        statuses: [QrPaymentStatus.PENDIENTE, QrPaymentStatus.ERROR],
      })
      .andWhere('qr.expires_at <= now()')
      .orderBy('qr.expires_at', 'ASC')
      .limit(100)
      .getMany();

    for (const qrPayment of pending) {
      if (!qrPayment.qrId) {
        const sale = await this.saleRepository.findOneBy({
          id: qrPayment.saleId,
        });
        if (sale) {
          await this.closeQrPayment(
            qrPayment,
            sale,
            QrPaymentStatus.EXPIRADO,
            'QR sin identificador BCB expiró',
            'QR_EXPIRED_WITHOUT_BCB_ID',
            'SYSTEM_SWEEP',
          );
        }
        continue;
      }

      await this.getStatus({ qrId: qrPayment.qrId });
    }
  }

  private async closeQrPayment(
    qrPayment: QrPayment,
    sale: Sale,
    qrStatus: QrPaymentStatus,
    message: string,
    eventType: string,
    source: string,
  ): Promise<ServiceResponse<any>> {
    try {
      const result = await this.qrPaymentRepository.manager.transaction(
        async (manager) => {
          const lockedQr = await manager.findOne(QrPayment, {
            where: { id: qrPayment.id },
            lock: { mode: 'pessimistic_write' },
          });
          if (!lockedQr) {
            return this.error('No se encontró el QR');
          }

          const lockedSale = await manager.findOne(Sale, {
            where: { id: sale.id },
            lock: { mode: 'pessimistic_write' },
          });
          if (!lockedSale) {
            return this.error('No se encontró la venta');
          }

          if (lockedQr.qrStatus === QrPaymentStatus.PAGADO) {
            return this.success(
              'El QR ya estaba pagado',
              await this.buildStatusResult(lockedQr, lockedSale, manager),
            );
          }

          lockedQr.qrStatus = qrStatus;
          lockedQr.expiredAt = new Date();
          lockedQr.lastCheckedAt = new Date();
          await manager.save(lockedQr);

          if (lockedSale.state === SaleState.PENDIENTE) {
            lockedSale.state = SaleState.EXPIRADO;
            await manager.save(lockedSale);
          }

          await this.audit(
            {
              saleId: lockedSale.id,
              qrPaymentId: lockedQr.id,
              qrId: lockedQr.qrId,
              eventType,
              source,
              outcome: qrStatus === QrPaymentStatus.EXPIRADO ? 'INFO' : 'WARN',
              message,
              responsePayload: { qrStatus, saleState: lockedSale.state },
            },
            manager,
          );

          return this.success(
            message,
            await this.buildStatusResult(lockedQr, lockedSale, manager),
          );
        },
      );

      return result;
    } catch (error: any) {
      const message = this.errorMessage(error);
      return this.error(message);
    }
  }

  private async ensureVoucher(
    manager: EntityManager,
    sale: Sale,
    qrPayment: QrPayment,
  ): Promise<Voucher> {
    const correlative = await manager.findOne(VoucherCorrelative, {
      where: { saleId: sale.id },
    });
    if (!correlative) {
      throw new Error(
        `No existe correlativo de voucher para la venta ${sale.id}`,
      );
    }

    let voucher = await manager.findOne(Voucher, {
      where: { voucherCorrelativeId: correlative.id },
    });

    if (!voucher) {
      voucher = await manager.save(
        manager.create(Voucher, {
          voucherCorrelativeId: correlative.id,
        }),
      );
      voucher = (await manager.findOne(Voucher, {
        where: { id: voucher.id },
      })) as Voucher;
    }

    if (qrPayment.qrStatus !== QrPaymentStatus.PAGADO) {
      this.logger.warn(
        `Voucher consultado/emitido para QR ${qrPayment.id} fuera de estado PAGADO`,
      );
    }

    return voucher;
  }

  private async buildStatusResult(
    qrPayment: QrPayment,
    sale: Sale,
    manager?: EntityManager,
  ): Promise<any> {
    const voucherRepository = manager
      ? manager.getRepository(Voucher)
      : this.voucherRepository;
    const correlativeRepository = manager
      ? manager.getRepository(VoucherCorrelative)
      : this.voucherCorrelativeRepository;

    const correlative = await correlativeRepository.findOneBy({
      saleId: sale.id,
    });
    const voucher = correlative
      ? await voucherRepository.findOneBy({
          voucherCorrelativeId: correlative.id,
        })
      : null;

    return {
      saleId: sale.id,
      saleCode: sale.code,
      saleState: sale.state,
      qrPaymentId: qrPayment.id,
      qrId: qrPayment.qrId,
      qrStatus: qrPayment.qrStatus,
      qrImage: qrPayment.qrImage,
      amount: qrPayment.amount,
      currencyCode: qrPayment.currencyCode,
      expiresAt: qrPayment.expiresAt,
      expiresAtLocal: this.formatDate(qrPayment.expiresAt),
      paidAt: qrPayment.paidAt,
      expiredAt: qrPayment.expiredAt,
      voucher: voucher
        ? {
            id: voucher.id,
            code: voucher.code,
            amount: voucher.amount,
            unitInstitutionId: sale.unitInstitutionId,
          }
        : null,
    };
  }

  private buildPaidResult(
    sale: Sale,
    qrPayment: QrPayment,
    voucher: Voucher,
  ): any {
    return {
      saleId: sale.id,
      saleCode: sale.code,
      saleState: sale.state,
      qrPaymentId: qrPayment.id,
      qrId: qrPayment.qrId,
      qrStatus: qrPayment.qrStatus,
      amount: qrPayment.amount,
      currencyCode: qrPayment.currencyCode,
      paidAt: qrPayment.paidAt,
      voucher: {
        id: voucher.id,
        code: voucher.code,
        amount: voucher.amount,
        unitInstitutionId: sale.unitInstitutionId,
      },
    };
  }

  private buildQrResult(sale: Sale, qrPayment: QrPayment): any {
    return {
      saleId: sale.id,
      saleCode: sale.code,
      qrPaymentId: qrPayment.id,
      qrId: qrPayment.qrId,
      qrStatus: qrPayment.qrStatus,
      qrImage: qrPayment.qrImage,
      amount: qrPayment.amount,
      currencyCode: qrPayment.currencyCode,
      expiresAt: qrPayment.expiresAt,
      expiresAtLocal: this.formatDate(qrPayment.expiresAt),
    };
  }

  private async resolveDestinationAccount(
    unit: UnitInstitution,
    qrPayment: QrPayment,
    sale: Sale,
  ): Promise<{
    accountId: number;
    destinationAccount: string;
    accountNumber: string;
    destinationCta: string;
    holderName: string;
    holderDocument: string;
    eif: string;
  }> {
    if (!unit.accountId) {
      throw new Error('La unidad institucional no tiene cuenta destino configurada');
    }

    const accountsResult = (await this.nats.firstValue(
      'accounts.findAllData',
      {},
    )) as BcbResponse;

    if (!accountsResult.serviceStatus || !Array.isArray(accountsResult.data)) {
      throw new Error('Servicio de cuentas no disponible');
    }

    const account = accountsResult.data.find(
      (item: any) => Number(item?.id) === Number(unit.accountId),
    );
    if (!account) {
      throw new Error(`No se encontró la cuenta destino ${unit.accountId}`);
    }

    if (account.state && String(account.state).toUpperCase() !== 'ACTIVO') {
      throw new Error(
        `La cuenta destino ${account.accountNumber} no está activa`,
      );
    }

    const eif = String(account.financialEntity?.eif ?? '').trim();
    if (!eif) {
      throw new Error(
        'La entidad financiera de la cuenta destino no tiene EIF configurado',
      );
    }

    let destinationCta = this.normalizeCta(account.cta);
    let holderName = String(account.name ?? '').trim();
    let holderDocument = String(account.ciNitTitular ?? '').trim();

    if (!destinationCta || destinationCta === '0') {
      const entitiesResult = (await this.nats.firstValue(
        'bcb.entities',
        {},
      )) as BcbResponse;

      if (!entitiesResult.serviceStatus) {
        throw new Error(
          'Servicio BCB no disponible para consultar las cuentas de la entidad',
        );
      }

      const entitiesData = entitiesResult.data ?? entitiesResult.raw;
      const bcbAccounts = Array.isArray(entitiesData?.cuentas)
        ? entitiesData.cuentas
        : Array.isArray(entitiesData?.datos?.cuentas)
          ? entitiesData.datos.cuentas
          : [];

      const bcbAccount = bcbAccounts.find(
        (item: any) =>
          String(item?.eif ?? '').trim() === eif &&
          this.normalizeCta(item?.eifCuenta) ===
            this.normalizeCta(account.accountNumber),
      );

      destinationCta = this.normalizeCta(bcbAccount?.cta);
      holderName = String(
        bcbAccount?.nombreTitular ?? holderName ?? '',
      ).trim();
      holderDocument = String(
        bcbAccount?.ciNitTitular ?? holderDocument ?? '',
      ).trim();

      if (!destinationCta || destinationCta === '0') {
        throw new Error(
          `La cuenta ${account.accountNumber} no tiene cta BCB activa`,
        );
      }
    }

    if (!holderName || !holderDocument) {
      throw new Error(
        'La cuenta destino no tiene titular o documento configurado para generar el QR',
      );
    }

    return {
      accountId: Number(account.id),
      destinationAccount: holderName,
      accountNumber: String(account.accountNumber ?? ''),
      destinationCta,
      holderName,
      holderDocument,
      eif,
    };
  }

  private buildBcbQrPayload(
    sale: Sale,
    product: Product,
    qrPayment: QrPayment,
    account: Awaited<ReturnType<QrPaymentsService['resolveDestinationAccount']>>,
    expiresAt: Date,
  ): Record<string, any> {
    const amount = Number(qrPayment.amount).toFixed(2);
    const metadata = this.buildBcbMetadata(sale, qrPayment);
    const glosa = this.normalizeBcbText(
      `${product.code} - ${product.name}`,
    );

    return {
      titularDestinatario: account.holderName.trim(),
      ciNitDestinatario: account.holderDocument.trim(),
      eif: account.eif.trim(),
      cuentaDestino: account.destinationCta.trim(),
      cuentaDestinoDistribucion: {
        [account.destinationCta]: Number(amount),
      },
      codMoneda: qrPayment.currencyCode.trim(),
      importe: Number(amount),
      glosa,
      fechaVencimiento: this.formatDate(expiresAt),
      unicoUso: true,
      codigoServicio: '0',
      metaData: metadata,
    };
  }

  private buildBcbMetadata(
    sale: Sale,
    qrPayment: QrPayment,
  ): Record<string, string> {
    return {
      origen: 'sales-service',
      schema: 'sales',
      message: 'bcbPaymentNotification',
      tipo: 'venta-qr',
      saleId: String(sale.id),
      saleCode: String(sale.code ?? ''),
      personId: String(sale.personId),
      productId: String(sale.productId),
      unitInstitutionId: String(sale.unitInstitutionId),
      qrPaymentId: String(qrPayment.id),
    };
  }

  private notificationFromOrder(
    statusData: any,
    order: any,
    qrId: string,
  ): BcbPaymentNotificationDto {
    return {
      idQR: qrId,
      idOrdenDestinatario: order?.idOrdenDestinatario,
      eif: String(order?.eif ?? 'BCB_STATUS_QUERY'),
      ciNitOriginante: order?.ciNitOriginante,
      nombreOriginante: order?.nombreOriginante,
      cuentaOrigen: order?.cuentaOrigen,
      eifOrigen: order?.eifOrigen,
      tipoNotificacion: order?.tipoNotificacion,
      codMoneda: String(order?.codMoneda ?? ''),
      importe:
        order?.importe === undefined ? undefined : Number(order?.importe),
      estado: BcbQrStatus.PROCESADO,
      metaData: order?.metaData ?? statusData?.datos?.metaData ?? {},
    };
  }

  private validateQrNotificationMetadata(
    qrPayment: QrPayment,
    sale: Sale,
    notification: BcbPaymentNotificationDto,
  ): string[] {
    const errors: string[] = [];
    const expected: Record<string, string> = {
      origen: 'sales-service',
      schema: 'sales',
      message: 'bcbPaymentNotification',
      tipo: 'venta-qr',
      saleId: String(qrPayment.saleId),
      personId: String(sale.personId),
      productId: String(sale.productId),
      unitInstitutionId: String(sale.unitInstitutionId),
      qrPaymentId: String(qrPayment.id),
    };

    for (const [key, expectedValue] of Object.entries(expected)) {
      const receivedValue = String(notification.metaData?.[key] ?? '').trim();
      if (receivedValue !== expectedValue) {
        errors.push(
          `${key}: se esperaba ${expectedValue} y se recibió ${receivedValue || 'vacío'}`,
        );
      }
    }

    return errors;
  }

  private validatePaidQrNotification(
    qrPayment: QrPayment,
    notification: BcbPaymentNotificationDto,
  ): string[] {
    const errors: string[] = [];
    const receivedAmount = Number(notification.importe);
    const expectedAmount = Number(qrPayment.amount);
    const receivedCurrency = String(notification.codMoneda ?? '').toUpperCase();
    const expectedCurrency = String(qrPayment.currencyCode ?? 'BOB').toUpperCase();

    if (!Number.isFinite(receivedAmount) || receivedAmount <= 0) {
      errors.push('importe: BCB no envió un monto válido');
    } else if (
      Math.round(receivedAmount * 100) !== Math.round(expectedAmount * 100)
    ) {
      errors.push(
        `importe: se esperaba ${expectedAmount.toFixed(2)} y se recibió ${receivedAmount.toFixed(2)}`,
      );
    }

    if (!receivedCurrency || receivedCurrency !== expectedCurrency) {
      errors.push(
        `codMoneda: se esperaba ${expectedCurrency} y se recibió ${receivedCurrency || 'vacío'}`,
      );
    }

    if (!notification.idOrdenDestinatario) {
      errors.push('idOrdenDestinatario: es obligatorio para confirmar el pago');
    }

    return errors;
  }

  private extractProcessedQrOrder(data: any): any | null {
    const orders = Array.isArray(data?.datos?.ordenes)
      ? data.datos.ordenes
      : [];
    return orders.find((order) => order?.estado === BcbQrStatus.PROCESADO) ?? null;
  }

  private isBcbGenerationSuccess(result: BcbResponse): boolean {
    if (!result.serviceStatus) return false;
    const data = result.data ?? result.raw;
    if (data?.error === true || data?.finalizado === false) return false;
    const generated = data?.datos ?? data;
    return Boolean(generated?.idQr && generated?.imagenQr);
  }

  private bcbErrorMessage(result: BcbResponse, fallback: string): string {
    const data = result.data ?? result.raw;
    return (
      data?.message ??
      data?.mensaje ??
      result.message ??
      fallback
    );
  }

  private safeBcbResponse(result: BcbResponse): any {
    const data = result.data ?? result.raw;
    if (!data || typeof data !== 'object') return data ?? null;
    return {
      serviceStatus: result.serviceStatus,
      message: data.message ?? data.mensaje ?? result.message ?? null,
      finalizado: data.finalizado,
      statusValidation: data.statusValidation,
      datos: data.datos
        ? {
            idQr: data.datos.idQr,
            statuses: Array.isArray(data.datos.ordenes)
              ? data.datos.ordenes.map((order: any) => order?.estado)
              : undefined,
          }
        : undefined,
    };
  }

  private buildDefaultQrExpiration(): Date {
    const date = new Date();
    date.setMinutes(date.getMinutes() + this.qrExpirationMinutes);
    return date;
  }

  private formatDate(date: Date): string {
    return new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'America/La_Paz',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
      .format(date)
      .replace(',', '');
  }

  private normalizeCta(value: unknown): string {
    return String(value ?? '').replace(/\D/g, '').trim();
  }

  private normalizeBcbText(value: unknown): string {
    return String(value ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private readPositiveNumber(value: string | undefined, fallback: number): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  private success<T>(message: string, data: T): ServiceResponse<T> {
    return { error: false, message, data };
  }

  private error(message: string, data: any = null): ServiceResponse<any> {
    return { error: true, message, data };
  }

  private async audit(
    input: Parameters<QrAuditLogsService['log']>[0],
    manager?: EntityManager,
  ): Promise<void> {
    await this.auditLogs.log(input, manager);
  }
}
