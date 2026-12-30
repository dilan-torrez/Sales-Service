import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { QrPayment } from './entities/qr-payment.entity';
import { Sale } from '../sales/entities/sale.entity';
import { Product } from '../products/entities/product.entity';
import { UnitInstitution } from '../unit_institutions/entities/unit-institution.entity';
import { CurrencyType } from '../currency_types/entities/currency-type.entity';
import { PaymentType } from '../payment_types/entities/payment-type.entity';
import { Voucher } from '../vouchers/entities/voucher.entity';
import { VoucherCorrelative } from '../voucher_correlatives/entities/voucher-correlative.entity';
import { QrAuditLogsModule } from '../qr_audit_logs/qr_audit_logs.module';
import { QrPaymentsMessagesController } from './qr_payments.controller';
import { QrPaymentsService } from './qr_payments.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      QrPayment,
      Sale,
      Product,
      UnitInstitution,
      CurrencyType,
      PaymentType,
      Voucher,
      VoucherCorrelative,
    ]),
    QrAuditLogsModule,
  ],
  controllers: [QrPaymentsMessagesController],
  providers: [QrPaymentsService],
  exports: [QrPaymentsService],
})
export class QrPaymentsModule {}
